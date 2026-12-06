import type { SupabaseClient } from '@supabase/supabase-js';
import { calcuttaResult, type CalcuttaCut, type CalcuttaResult } from '@hgt/scoring';
import { applyPlayoff, loadPointsEvent, strokePlacings } from '@/lib/pointsCore';
import { playerNames } from '@/lib/skins';

export type CalcuttaMode = 'off' | 'live' | 'silent' | 'auction';
export const DEFAULT_PLACES = [50, 30, 20];

export type LotRow = { playerId: string; buyerPlayerId: string | null; buyerName: string | null; priceCents: number; halfBack: boolean };
export type CalcuttaSettings = {
  mode: CalcuttaMode;
  places: number[];
  cuts: CalcuttaCut[];
  /** Silent bids (0054); defaults before 0054 is on the database. */
  deadline: string | null;
  minBidCents: number;
  raiseCents: number;
  closedAt: string | null;
  /** Live bidding in the app (0055): the player up for auction now. */
  upPlayerId: string | null;
};
export type CalcuttaView = CalcuttaSettings & {
  lots: LotRow[];
  names: Record<string, string>;
  result: CalcuttaResult;
  /** Placings are known (every card signed). */
  placed: boolean;
};

const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n >= 0) : []);
const cutsOf = (v: unknown): CalcuttaCut[] =>
  Array.isArray(v) ? v.filter((c) => c && typeof c.name === 'string' && Number.isFinite(Number(c.pct))).map((c) => ({ name: String(c.name), pct: Number(c.pct) })) : [];

/** The event's Calcutta settings, or null before 0053 is on the database. */
export async function calcuttaSettings(client: SupabaseClient, eventId: string): Promise<CalcuttaSettings | null> {
  const { data, error } = await client.from('events').select('calcutta_mode, calcutta_places, calcutta_cuts').eq('id', eventId).maybeSingle();
  if (error || !data) return null;
  const places = nums(data.calcutta_places);
  const { data: si } = await client.from('events').select('calcutta_bid_deadline, calcutta_min_bid_cents, calcutta_raise_cents, calcutta_closed_at').eq('id', eventId).maybeSingle();
  return {
    mode: (data.calcutta_mode ?? 'off') as CalcuttaMode,
    places: places.length ? places : DEFAULT_PLACES,
    cuts: cutsOf(data.calcutta_cuts),
    deadline: (si?.calcutta_bid_deadline as string | null) ?? null,
    minBidCents: Number(si?.calcutta_min_bid_cents ?? 0),
    raiseCents: Number(si?.calcutta_raise_cents ?? 500),
    closedAt: (si?.calcutta_closed_at as string | null) ?? null,
    upPlayerId: await upPlayer(client, eventId),
  };
}

async function upPlayer(client: SupabaseClient, eventId: string): Promise<string | null> {
  const { data } = await client.from('events').select('calcutta_up_player_id').eq('id', eventId).maybeSingle();
  return (data?.calcutta_up_player_id as string | null) ?? null;
}

/** Silent bidding is open: mode 'silent', a deadline still ahead, not closed early. */
export function biddingOpen(s: CalcuttaSettings, now = Date.now()): boolean {
  return s.mode === 'silent' && !s.closedAt && !!s.deadline && now < new Date(s.deadline).getTime();
}

export type HighBid = { playerId: string; bidderId: string; amountCents: number; bids: number };

/** The high bid on each player (service role). */
export async function highBids(admin: SupabaseClient, eventId: string): Promise<Map<string, HighBid>> {
  const { data, error } = await admin.from('calcutta_bids').select('player_id, bidder_id, amount_cents').eq('event_id', eventId).order('amount_cents', { ascending: false });
  if (error) throw new Error(error.message);
  const out = new Map<string, HighBid>();
  for (const b of (data ?? []) as { player_id: string; bidder_id: string; amount_cents: number }[]) {
    const h = out.get(b.player_id);
    if (h) h.bids++;
    else out.set(b.player_id, { playerId: b.player_id, bidderId: b.bidder_id, amountCents: b.amount_cents, bids: 1 });
  }
  return out;
}

/**
 * Close silent bidding once (service role): marks the event closed, then writes each player's high bid as the sale.
 * Returns false when it was already closed (another request got there first).
 */
export async function closeSilent(admin: SupabaseClient, eventId: string): Promise<boolean> {
  const { data, error } = await admin.from('events').update({ calcutta_closed_at: new Date().toISOString() }).eq('id', eventId).is('calcutta_closed_at', null).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return false;
  const highs = [...(await highBids(admin, eventId)).values()];
  if (highs.length) {
    const { error: uErr } = await admin.from('calcutta_lots').upsert(highs.map((h) => ({
      event_id: eventId, player_id: h.playerId, buyer_player_id: h.bidderId, buyer_name: null, price_cents: h.amountCents, half_back: false, updated_at: new Date().toISOString(),
    })));
    if (uErr) throw new Error(uErr.message);
  }
  return true;
}

/** If the deadline has passed and bidding is not closed yet, close it now. Returns the settings as they now stand. */
export async function closeIfDue(admin: SupabaseClient, eventId: string, s: CalcuttaSettings): Promise<CalcuttaSettings> {
  if (s.mode !== 'silent' || s.closedAt || !s.deadline || Date.now() < new Date(s.deadline).getTime()) return s;
  await closeSilent(admin, eventId);
  return { ...s, closedAt: new Date().toISOString() };
}

export async function calcuttaLots(admin: SupabaseClient, eventId: string): Promise<LotRow[]> {
  const { data, error } = await admin.from('calcutta_lots').select('player_id, buyer_player_id, buyer_name, price_cents, half_back').eq('event_id', eventId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { player_id: string; buyer_player_id: string | null; buyer_name: string | null; price_cents: number; half_back: boolean }[]).map((r) => ({
    playerId: r.player_id, buyerPlayerId: r.buyer_player_id, buyerName: r.buyer_name, priceCents: r.price_cents, halfBack: r.half_back,
  }));
}

/** Everything the event page shows (service role). Payouts once every card is signed (and any playoff recorded). */
export async function eventCalcutta(admin: SupabaseClient, eventId: string, settings: CalcuttaSettings): Promise<CalcuttaView> {
  const lots = await calcuttaLots(admin, eventId);
  let placings = null;
  try {
    const ev = await loadPointsEvent(admin, eventId);
    placings = await strokePlacings(admin, ev);
    if (ev.event_type === 'championship') placings = applyPlayoff(placings, ev.playoff_winner_id ?? null);
  } catch {
    placings = null;
  }
  const result = calcuttaResult(lots.map((l) => ({ playerId: l.playerId, priceCents: l.priceCents, halfBack: l.halfBack })), settings.cuts, settings.places, placings);
  const ids = new Set<string>();
  for (const l of lots) {
    ids.add(l.playerId);
    if (l.buyerPlayerId) ids.add(l.buyerPlayerId);
  }
  for (const p of result.payouts) ids.add(p.playerId);
  return { ...settings, lots, names: ids.size ? await playerNames(admin, ids) : {}, result, placed: placings !== null };
}

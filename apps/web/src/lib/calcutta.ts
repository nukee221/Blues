import type { SupabaseClient } from '@supabase/supabase-js';
import { calcuttaResult, type CalcuttaCut, type CalcuttaResult } from '@hgt/scoring';
import { applyPlayoff, loadPointsEvent, strokePlacings } from '@/lib/pointsCore';
import { playerNames } from '@/lib/skins';

export type CalcuttaMode = 'off' | 'live' | 'silent' | 'auction';
export const DEFAULT_PLACES = [50, 30, 20];

export type LotRow = { playerId: string; buyerPlayerId: string | null; buyerName: string | null; priceCents: number; halfBack: boolean };
export type CalcuttaSettings = { mode: CalcuttaMode; places: number[]; cuts: CalcuttaCut[] };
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
  return { mode: (data.calcutta_mode ?? 'off') as CalcuttaMode, places: places.length ? places : DEFAULT_PLACES, cuts: cutsOf(data.calcutta_cuts) };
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

'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { assertOnTour } from '@/lib/tourAccess';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { skinsAllowed } from '@/lib/skins';
import { biddingOpen, calcuttaLots, calcuttaSettings, closeIfDue, closeSilent, highBids } from '@/lib/calcutta';
import { playerNames } from '@/lib/skins';
import { centralInputToIso } from '@/lib/time';
import { dollars } from '@/lib/money';

const settingsSchema = z.object({
  mode: z.enum(['off', 'live', 'silent', 'auction']),
  /** Silent bids: deadline as typed (Central, YYYY-MM-DDTHH:mm), minimum first bid and raise. */
  deadline: z.string().optional(),
  minBidCents: z.number().int().min(0).max(10000000).optional(),
  raiseCents: z.number().int().min(100).max(1000000).optional(),
  places: z.array(z.number().min(0).max(100)).min(1).max(20),
  cuts: z.array(z.object({ name: z.string().trim().min(1).max(40), pct: z.number().min(0).max(50) })).max(5),
});

async function editableEvent(id: string) {
  const admin = createAdminClient();
  const { data: ev, error } = await admin.from('events').select('id, status, format, scoring, calcutta_mode, calcutta_places, calcutta_cuts').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
  if (!skinsAllowed(ev)) throw new ActionError(ACT.invalid, 'The Calcutta is for individual stroke-play events');
  if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
  return { admin, ev };
}

/** Commissioner: Calcutta on/off, the % per place and the cuts off the top. Logged. */
export async function setCalcutta(eventId: string, settings: z.input<typeof settingsSchema>): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const s = settingsSchema.parse(settings);
    const total = s.places.reduce((a, b) => a + b, 0);
    if (Math.abs(total - 100) > 0.001) throw new ActionError(ACT.invalid, `The places must add up to 100% (now ${Math.round(total * 100) / 100}%)`);
    if (s.cuts.reduce((a, c) => a + c.pct, 0) > 50) throw new ActionError(ACT.invalid, 'The cuts can be at most 50% in all');
    const { admin, ev } = await editableEvent(id);
    const update: Record<string, unknown> = { calcutta_mode: s.mode, calcutta_places: s.places, calcutta_cuts: s.cuts };
    if (s.mode === 'silent') {
      const iso = centralInputToIso(s.deadline ?? '');
      if (!iso) throw new ActionError(ACT.invalid, 'Set when bidding closes');
      const before = await calcuttaSettings(admin, id);
      update.calcutta_bid_deadline = iso;
      update.calcutta_min_bid_cents = s.minBidCents ?? 0;
      update.calcutta_raise_cents = s.raiseCents ?? 500;
      // A new deadline still ahead reopens bidding.
      if (new Date(iso).getTime() > Date.now() && before?.deadline !== iso) update.calcutta_closed_at = null;
    }
    if (s.mode === 'auction') {
      update.calcutta_min_bid_cents = s.minBidCents ?? 0;
      update.calcutta_raise_cents = s.raiseCents ?? 500;
    }
    const { error } = await admin.from('events').update(update).eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({
      actor_player_id: player.id, entity: 'event', entity_id: id,
      before: { calcutta_mode: ev.calcutta_mode, calcutta_places: ev.calcutta_places, calcutta_cuts: ev.calcutta_cuts },
      after: { calcutta_mode: s.mode, calcutta_places: s.places, calcutta_cuts: s.cuts },
    });
    return null;
  });
}

const lotSchema = z.object({
  playerId: z.string().uuid(),
  buyerPlayerId: z.string().uuid().nullable(),
  buyerName: z.string().trim().max(60).nullable(),
  priceCents: z.number().int().min(0).max(10000000),
  halfBack: z.boolean(),
});

/** Commissioner: record who bought a player and for how much (or clear it with null). Logged. */
export async function saveLot(eventId: string, playerId: string, lot: Omit<z.input<typeof lotSchema>, 'playerId'> | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const pid = z.string().uuid().parse(playerId);
    const { admin } = await editableEvent(id);
    const { data: reg, error: rErr } = await admin.from('registrations').select('status').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!reg || reg.status !== 'registered') throw new ActionError(ACT.notRegistered, 'The player is not registered for the event');
    const { data: before } = await admin.from('calcutta_lots').select('buyer_player_id, buyer_name, price_cents, half_back').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (lot === null) {
      const { error } = await admin.from('calcutta_lots').delete().eq('event_id', id).eq('player_id', pid);
      if (error) throw new Error(error.message);
    } else {
      const l = lotSchema.parse({ ...lot, playerId: pid });
      const name = l.buyerPlayerId ? null : l.buyerName || null;
      if (!l.buyerPlayerId && !name) throw new ActionError(ACT.invalid, 'Pick the buyer or type their name');
      const { error } = await admin.from('calcutta_lots').upsert({
        event_id: id, player_id: pid, buyer_player_id: l.buyerPlayerId, buyer_name: name, price_cents: l.priceCents, half_back: l.halfBack, updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
    }
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'calcutta_lot', entity_id: id, before: { player_id: pid, ...(before ?? {}) }, after: lot === null ? null : { player_id: pid, ...lot } });
    return null;
  });
}

/** A tour player bids on a player in the field while silent bidding is open. */
export async function placeBid(eventId: string, playerId: string, amountCents: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(eventId);
    const pid = z.string().uuid().parse(playerId);
    const amount = z.number().int().min(100).max(10000000).parse(amountCents);
    const admin = createAdminClient();
    const settings = await calcuttaSettings(admin, id);
    if (!settings || (settings.mode !== 'silent' && settings.mode !== 'auction')) throw new ActionError(ACT.invalid, 'This event has no bidding in the app');
    if (settings.mode === 'auction') {
      if (settings.upPlayerId !== pid) throw new ActionError(ACT.invalid, 'That player is not up for auction now');
    } else if (!biddingOpen(settings)) {
      await closeIfDue(admin, id, settings);
      throw new ActionError(ACT.registrationClosed, 'Bidding is closed');
    }
    const { data: reg, error: rErr } = await admin.from('registrations').select('status').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!reg || reg.status !== 'registered') throw new ActionError(ACT.notRegistered, 'That player is not in the field');
    const high = (await highBids(admin, id)).get(pid);
    const need = high ? high.amountCents + settings.raiseCents : Math.max(100, settings.minBidCents);
    if (amount < need) throw new ActionError(ACT.invalid, `Bid at least ${dollars(need)}`);
    const { error } = await admin.from('calcutta_bids').insert({ event_id: id, player_id: pid, bidder_id: player.id, amount_cents: amount });
    if (error) {
      if (error.code === '23505') throw new ActionError(ACT.invalid, 'Someone just bid that much: bid higher');
      throw new Error(error.message);
    }
    return null;
  });
}

/** Commissioner: close silent bidding now; the high bids become the sales. Logged. */
export async function closeBidding(eventId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const { admin } = await editableEvent(id);
    if (!(await closeSilent(admin, id))) throw new ActionError(ACT.invalid, 'Bidding is already closed');
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { calcutta_closed_at: null }, after: { calcutta_closed_at: 'closed early' } });
    return null;
  });
}

async function auctionEvent(id: string) {
  const { admin } = await editableEvent(id);
  const settings = await calcuttaSettings(admin, id);
  if (!settings || settings.mode !== 'auction') throw new ActionError(ACT.invalid, 'Set the Calcutta to live bidding in the app first');
  return { admin, settings };
}

/** Commissioner (live in the app): put a player up for auction. Earlier bids on them are cleared. */
export async function putUp(eventId: string, playerId: string): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const pid = z.string().uuid().parse(playerId);
    const { admin, settings } = await auctionEvent(id);
    if (settings.upPlayerId) throw new ActionError(ACT.invalid, 'Sell or pass the player up now first');
    const { data: reg } = await admin.from('registrations').select('status').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (!reg || reg.status !== 'registered') throw new ActionError(ACT.notRegistered, 'That player is not in the field');
    const { data: lot } = await admin.from('calcutta_lots').select('player_id').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (lot) throw new ActionError(ACT.invalid, 'That player is already sold: clear the sale first');
    const { error: dErr } = await admin.from('calcutta_bids').delete().eq('event_id', id).eq('player_id', pid);
    if (dErr) throw new Error(dErr.message);
    const { error } = await admin.from('events').update({ calcutta_up_player_id: pid, calcutta_up_since: new Date().toISOString() }).eq('id', id).is('calcutta_up_player_id', null);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Commissioner (live in the app): Sold to the high bidder, or Pass (nobody buys them now). Logged when sold. */
export async function endUp(eventId: string, sold: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const { admin, settings } = await auctionEvent(id);
    const pid = settings.upPlayerId;
    if (!pid) throw new ActionError(ACT.invalid, 'Nobody is up for auction');
    if (sold) {
      const high = (await highBids(admin, id)).get(pid);
      if (!high) throw new ActionError(ACT.invalid, 'No bids yet: Pass instead');
      const { error } = await admin.from('calcutta_lots').upsert({
        event_id: id, player_id: pid, buyer_player_id: high.bidderId, buyer_name: null, price_cents: high.amountCents, half_back: false, updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'calcutta_lot', entity_id: id, before: null, after: { player_id: pid, buyer_player_id: high.bidderId, price_cents: high.amountCents, sold: 'live in app' } });
    } else {
      const { error } = await admin.from('calcutta_bids').delete().eq('event_id', id).eq('player_id', pid);
      if (error) throw new Error(error.message);
    }
    const { error } = await admin.from('events').update({ calcutta_up_player_id: null, calcutta_up_since: null }).eq('id', id);
    if (error) throw new Error(error.message);
    return null;
  });
}

export type AuctionState = {
  up: { playerId: string; name: string; highCents: number | null; highBidder: string | null; mine: boolean; bids: number; nextCents: number } | null;
  sold: { playerId: string; name: string; buyer: string; priceCents: number }[];
  left: { playerId: string; name: string }[];
  potCents: number;
};

/** Live bidding in the app: what is up now, what has sold, who is left. Polled by the event and admin pages. */
export async function auctionState(eventId: string): Promise<ActionResult<AuctionState>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(eventId);
    const admin = createAdminClient();
    const settings = await calcuttaSettings(admin, id);
    if (!settings || settings.mode !== 'auction') throw new ActionError(ACT.invalid, 'No live bidding for this event');
    const [{ data: regs }, lots, highs] = await Promise.all([
      admin.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered'),
      calcuttaLots(admin, id),
      highBids(admin, id),
    ]);
    const field = ((regs ?? []) as { player_id: string }[]).map((r) => r.player_id);
    const ids = new Set<string>(field);
    for (const l of lots) if (l.buyerPlayerId) ids.add(l.buyerPlayerId);
    for (const h of highs.values()) ids.add(h.bidderId);
    const names = ids.size ? await playerNames(admin, ids) : {};
    const nm = (pid: string) => names[pid] ?? 'Player';
    const soldIds = new Set(lots.map((l) => l.playerId));
    const upId = settings.upPlayerId;
    const h = upId ? highs.get(upId) : undefined;
    return {
      up: upId ? {
        playerId: upId, name: nm(upId), highCents: h?.amountCents ?? null, highBidder: h ? nm(h.bidderId) : null, mine: h?.bidderId === player.id, bids: h?.bids ?? 0,
        nextCents: h ? h.amountCents + settings.raiseCents : Math.max(100, settings.minBidCents),
      } : null,
      sold: lots.map((l) => ({ playerId: l.playerId, name: nm(l.playerId), buyer: l.buyerPlayerId ? nm(l.buyerPlayerId) : l.buyerName ?? 'Buyer', priceCents: l.priceCents })).sort((a, b) => a.name.localeCompare(b.name)),
      left: field.filter((pid) => !soldIds.has(pid) && pid !== upId).map((pid) => ({ playerId: pid, name: nm(pid) })).sort((a, b) => a.name.localeCompare(b.name)),
      potCents: lots.reduce((t, l) => t + l.priceCents, 0),
    };
  });
}

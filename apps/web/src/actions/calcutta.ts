'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { skinsAllowed } from '@/lib/skins';
import { biddingOpen, calcuttaSettings, closeIfDue, closeSilent, highBids } from '@/lib/calcutta';
import { centralInputToIso } from '@/lib/time';
import { dollars } from '@/lib/money';

const settingsSchema = z.object({
  mode: z.enum(['off', 'live', 'silent']),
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
    const id = z.string().uuid().parse(eventId);
    const pid = z.string().uuid().parse(playerId);
    const amount = z.number().int().min(100).max(10000000).parse(amountCents);
    const admin = createAdminClient();
    const settings = await calcuttaSettings(admin, id);
    if (!settings || settings.mode !== 'silent') throw new ActionError(ACT.invalid, 'This event has no silent bidding');
    if (!biddingOpen(settings)) {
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

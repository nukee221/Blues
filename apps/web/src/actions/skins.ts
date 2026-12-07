'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { assertOnTour } from '@/lib/tourAccess';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { SKINS_MODES, skinsAllowed } from '@/lib/skins';

const settingsSchema = z.object({
  mode: z.enum(SKINS_MODES as [string, ...string[]]),
  carry: z.boolean(),
  buyInCents: z.number().int().min(0).max(100000),
  players: z.array(z.string().uuid()),
});

/** Commissioner: the event's skins game (off/gross/net/both, carry-overs, buy-in) and who is in it. Logged. */
export async function setSkins(eventId: string, settings: z.input<typeof settingsSchema>): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const s = settingsSchema.parse(settings);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, format, scoring, skins_mode, skins_carry, skins_buy_in_cents').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (!skinsAllowed(ev)) throw new ActionError(ACT.invalid, 'Skins are for individual stroke-play events');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    const { data: regs, error: rErr } = await admin.from('registrations').select('player_id, in_skins').eq('event_id', id).eq('status', 'registered');
    if (rErr) throw new Error(rErr.message);
    const rows = (regs ?? []) as { player_id: string; in_skins: boolean }[];
    const registered = new Set(rows.map((r) => r.player_id));
    if (s.players.some((p) => !registered.has(p))) throw new ActionError(ACT.notRegistered, 'Every player must be registered for the event');
    const want = new Set(s.players);
    const { error: uErr } = await admin.from('events').update({ skins_mode: s.mode, skins_carry: s.carry, skins_buy_in_cents: s.buyInCents }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    const changed = rows.filter((r) => r.in_skins !== want.has(r.player_id));
    for (const r of changed) {
      const { error: e2 } = await admin.from('registrations').update({ in_skins: want.has(r.player_id) }).eq('event_id', id).eq('player_id', r.player_id);
      if (e2) throw new Error(e2.message);
    }
    await admin.from('audit_log').insert({
      actor_player_id: player.id, entity: 'event', entity_id: id,
      before: { skins_mode: ev.skins_mode, skins_carry: ev.skins_carry, skins_buy_in_cents: ev.skins_buy_in_cents, in_skins: rows.filter((r) => r.in_skins).map((r) => r.player_id) },
      after: { skins_mode: s.mode, skins_carry: s.carry, skins_buy_in_cents: s.buyInCents, in_skins: [...want] },
    });
    return null;
  });
}

/** A registered player puts themselves in or out of the skins while sign-up is open. */
export async function setOwnSkins(eventId: string, inSkins: boolean): Promise<ActionResult<{ inSkins: boolean }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(eventId);
    const on = z.boolean().parse(inSkins);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, registration_deadline, cancelled_at, skins_mode').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.skins_mode === 'off') throw new ActionError(ACT.invalid, 'This event has no skins');
    const open = !ev.cancelled_at && ev.status === 'published' && !!ev.registration_deadline && Date.now() < new Date(ev.registration_deadline).getTime();
    if (!open) throw new ActionError(ACT.registrationClosed, 'Sign-up is closed: ask a commissioner');
    const { data: reg, error: rErr } = await admin.from('registrations').select('id, status').eq('event_id', id).eq('player_id', player.id).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!reg || reg.status !== 'registered') throw new ActionError(ACT.notRegistered, 'Sign up for the event first');
    const { error: uErr } = await admin.from('registrations').update({ in_skins: on }).eq('id', reg.id);
    if (uErr) throw new Error(uErr.message);
    return { inSkins: on };
  });
}

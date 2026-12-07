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
  type: z.enum(['match', 'pool']),
  cents: z.number().int().min(0).max(100000),
  players: z.array(z.string().uuid()),
});

/** Commissioner: the event's Nassau (off/gross/net/both, head-to-head or pool, amount) and who is in it. Logged. */
export async function setNassau(eventId: string, settings: z.input<typeof settingsSchema>): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const s = settingsSchema.parse(settings);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, format, scoring, nassau_mode, nassau_type, nassau_cents').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (!skinsAllowed(ev)) throw new ActionError(ACT.invalid, 'Nassau is for individual stroke-play events');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    const { data: regs, error: rErr } = await admin.from('registrations').select('player_id, in_nassau').eq('event_id', id).eq('status', 'registered');
    if (rErr) throw new Error(rErr.message);
    const rows = (regs ?? []) as { player_id: string; in_nassau: boolean }[];
    const registered = new Set(rows.map((r) => r.player_id));
    if (s.players.some((p) => !registered.has(p))) throw new ActionError(ACT.notRegistered, 'Every player must be registered for the event');
    const want = new Set(s.players);
    const { error: uErr } = await admin.from('events').update({ nassau_mode: s.mode, nassau_type: s.type, nassau_cents: s.cents }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    for (const r of rows.filter((x) => x.in_nassau !== want.has(x.player_id))) {
      const { error: e2 } = await admin.from('registrations').update({ in_nassau: want.has(r.player_id) }).eq('event_id', id).eq('player_id', r.player_id);
      if (e2) throw new Error(e2.message);
    }
    await admin.from('audit_log').insert({
      actor_player_id: player.id, entity: 'event', entity_id: id,
      before: { nassau_mode: ev.nassau_mode, nassau_type: ev.nassau_type, nassau_cents: ev.nassau_cents, in_nassau: rows.filter((r) => r.in_nassau).map((r) => r.player_id) },
      after: { nassau_mode: s.mode, nassau_type: s.type, nassau_cents: s.cents, in_nassau: [...want] },
    });
    return null;
  });
}

/** A registered player puts themselves in or out of the Nassau while sign-up is open. */
export async function setOwnNassau(eventId: string, on: boolean): Promise<ActionResult<{ on: boolean }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(eventId);
    const want = z.boolean().parse(on);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, registration_deadline, cancelled_at, nassau_mode').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.nassau_mode === 'off') throw new ActionError(ACT.invalid, 'This event has no Nassau');
    const open = !ev.cancelled_at && ev.status === 'published' && !!ev.registration_deadline && Date.now() < new Date(ev.registration_deadline).getTime();
    if (!open) throw new ActionError(ACT.registrationClosed, 'Sign-up is closed: ask a commissioner');
    const { data: reg, error: rErr } = await admin.from('registrations').select('id, status').eq('event_id', id).eq('player_id', player.id).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!reg || reg.status !== 'registered') throw new ActionError(ACT.notRegistered, 'Sign up for the event first');
    const { error: uErr } = await admin.from('registrations').update({ in_nassau: want }).eq('id', reg.id);
    if (uErr) throw new Error(uErr.message);
    return { on: want };
  });
}

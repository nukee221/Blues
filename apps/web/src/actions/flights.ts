'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { FLIGHTS } from '@/lib/flights';

/** Commissioner: each registered player's flight (A–D, or null for none). Only the changed rows are written. Logged. */
export async function setFlights(eventId: string, flights: Record<string, string | null>): Promise<ActionResult<{ changed: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const wanted = z.record(z.string().uuid(), z.enum(FLIGHTS).nullable()).parse(flights);
    const admin = createAdminClient();
    const { data: ev, error: eErr } = await admin.from('events').select('id, format, scoring').eq('id', id).maybeSingle();
    if (eErr) throw new Error(eErr.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.format !== 'stroke' || ev.scoring === 'best_ball' || ev.scoring === 'shamble') throw new ActionError(ACT.invalid, 'Flights are for individual stroke-play events');
    const { data: regs, error } = await admin.from('registrations').select('player_id, flight').eq('event_id', id).eq('status', 'registered');
    if (error) throw new Error(error.message);
    const current = new Map(((regs ?? []) as { player_id: string; flight: string | null }[]).map((r) => [r.player_id, r.flight]));
    const changes: { player_id: string; before: string | null; after: string | null }[] = [];
    for (const [pid, f] of Object.entries(wanted)) {
      if (!current.has(pid)) throw new ActionError(ACT.notRegistered, 'Every player must be registered for the event');
      if ((current.get(pid) ?? null) !== f) changes.push({ player_id: pid, before: current.get(pid) ?? null, after: f });
    }
    for (const c of changes) {
      const { error: uErr } = await admin.from('registrations').update({ flight: c.after }).eq('event_id', id).eq('player_id', c.player_id);
      if (uErr) throw new Error(uErr.message);
    }
    if (changes.length) await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { flights: changes.map((c) => [c.player_id, c.before]) }, after: { flights: changes.map((c) => [c.player_id, c.after]) } });
    return { changed: changes.length };
  });
}

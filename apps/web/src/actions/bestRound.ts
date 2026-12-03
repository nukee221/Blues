'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/** Commissioner: only each player's (or team's) best round counts, on or off. Not on a final event. Logged. */
export async function setBestRoundOnly(eventId: string, on: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const value = z.boolean().parse(on);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, format, best_round_only').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.format !== 'stroke') throw new ActionError(ACT.invalid, 'Best round only is for stroke-play events');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    if (ev.best_round_only === value) return null;
    const { error: uErr } = await admin.from('events').update({ best_round_only: value }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { best_round_only: ev.best_round_only }, after: { best_round_only: value } });
    return null;
  });
}

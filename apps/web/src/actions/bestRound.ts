'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { finalizeEvent } from '@/actions/points';

/**
 * Commissioner: only each player's (or team's) best round counts, on or off. Allowed on
 * imported and final events (those are usually already final). A final event also
 * recalculates its season points the same way as Recalculate (overrides kept). Logged.
 */
export async function setBestRoundOnly(eventId: string, on: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const value = z.boolean().parse(on);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, format, best_round_only, cancelled_at').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.format !== 'stroke') throw new ActionError(ACT.invalid, 'Best round only is for stroke-play events');
    if (ev.cancelled_at) throw new ActionError(ACT.wrongStatus, 'This event is cancelled: it does not count');
    if (ev.best_round_only === value) return null;
    const { error: uErr } = await admin.from('events').update({ best_round_only: value }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { best_round_only: ev.best_round_only }, after: { best_round_only: value } });
    // In-progress events are awarded when they are finalized; a final event would otherwise leave standings stale.
    if (ev.status === 'final') {
      const revert = async () => {
        const { error: revertErr } = await admin.from('events').update({ best_round_only: ev.best_round_only === true }).eq('id', id);
        if (revertErr) throw new Error(revertErr.message);
      };
      try {
        const rec = await finalizeEvent(id);
        if (!rec.ok) {
          await revert();
          throw new ActionError(rec.code ?? ACT.invalid, rec.error);
        }
      } catch (e) {
        if (e instanceof ActionError) throw e;
        await revert();
        throw e;
      }
    }
    return null;
  });
}

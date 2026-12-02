'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { loadPointsEvent, strokePlacings, tiedLeaders } from '@/lib/pointsCore';

/**
 * Commissioner: record who won the playoff for 1st at the Season Championship (null clears it).
 * Only a player tied for 1st after every round can be the winner. Logged.
 */
export async function setChampionshipPlayoff(eventId: string, playerId: string | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const winner = playerId === null ? null : z.string().uuid().parse(playerId);
    const admin = createAdminClient();
    const ev = await loadPointsEvent(admin, id);
    if (ev.event_type !== 'championship') throw new ActionError(ACT.invalid, 'Only the Season Championship has a playoff here');
    if (ev.status === 'final') throw new ActionError(ACT.wrongStatus, 'Reopen the event to change the playoff winner');
    if (winner) {
      const tied = tiedLeaders(await strokePlacings(admin, ev));
      if (!tied.includes(winner)) throw new ActionError(ACT.invalid, 'That player is not tied for 1st');
    }
    const { error } = await admin.from('events').update({ playoff_winner_id: winner }).eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { playoff_winner_id: ev.playoff_winner_id ?? null }, after: { playoff_winner_id: winner } });
    return null;
  });
}

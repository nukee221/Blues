'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { parsePointsList } from '@/lib/pointsOptions';

const schema = z.object({
  multiplier: z.union([z.literal(1), z.literal(2)]),
  /** Team events, LIV style: "330, 110, 90 …" (blank = team points only). */
  individual: z.string().max(2000).default(''),
  noPoints: z.boolean().default(false),
});

/** Commissioner: the event's points options (0045): double points, individual points too, or no season points. Logged. */
export async function setPointsOptions(eventId: string, input: z.input<typeof schema>): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const o = schema.parse(input);
    let individual: number[] | null;
    try {
      individual = parsePointsList(o.individual);
    } catch (e) {
      throw new ActionError(ACT.invalid, e instanceof Error ? e.message : 'Check the points list');
    }
    const admin = createAdminClient();
    const { data: ev } = await admin.from('events').select('id, status, scoring, format, points_multiplier, individual_points, no_points').eq('id', id).maybeSingle();
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.status === 'final') throw new ActionError(ACT.wrongStatus, 'Reopen the event first: its points are already given');
    const team = ev.format !== 'match_play' && (ev.scoring === 'best_ball' || ev.scoring === 'shamble');
    if (individual && !team) throw new ActionError(ACT.invalid, 'Individual points on top are for team events');
    const after = { points_multiplier: o.multiplier, individual_points: individual, no_points: o.noPoints };
    const { error } = await admin.from('events').update(after).eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { points_multiplier: ev.points_multiplier, individual_points: ev.individual_points, no_points: ev.no_points }, after: { action: 'points_options', ...after } });
    return null;
  });
}

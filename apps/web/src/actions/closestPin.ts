'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/** Commissioner: the round's closest-to-the-pin holes (any of 1–18; empty turns it off). Logged. */
export async function setCtpHoles(roundId: string, holes: number[]): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(roundId);
    const list = [...new Set(z.array(z.number().int().min(1).max(18)).max(18).parse(holes))].sort((a, b) => a - b);
    const admin = createAdminClient();
    const { data: r, error } = await admin.from('rounds').select('id, event_id, ctp_holes').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    const { error: uErr } = await admin.from('rounds').update({ ctp_holes: list }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'round', entity_id: id, before: { ctp_holes: r.ctp_holes }, after: { ctp_holes: list } });
    return null;
  });
}

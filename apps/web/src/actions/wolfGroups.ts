'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { roundForMe } from '@/lib/casualRoundServer';
import { areLinked, latestHole } from '@/lib/wolfGroupsServer';
import { reactionInput } from '@/lib/wolfGroups';

/** Send another group playing wolf a reaction (0084): an emoji, a needle or a short message. At most 10 a minute. */
export async function sendReaction(fromRound: string, toRound: string, input: { emoji?: string | null; body?: string | null }): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const to = z.string().uuid().parse(toRound);
    const admin = createAdminClient();
    if (!(await roundForMe(admin, fromRound, player.id))) throw new ActionError(ACT.notFound, 'Round not found');
    if (!(await areLinked(admin, fromRound, to))) throw new ActionError(ACT.notFound, 'That group isn’t playing with yours');
    const r = reactionInput(input);
    if (!r) throw new ActionError(ACT.invalid, 'Pick a reaction or write up to 60 characters');
    const { count, error: ce } = await admin.from('round_reactions').select('id', { count: 'exact', head: true }).eq('from_player', player.id).gte('created_at', new Date(Date.now() - 60_000).toISOString());
    if (ce) throw new ActionError(ACT.invalid, 'Reactions need the latest database update (0084)');
    if ((count ?? 0) >= 10) throw new ActionError(ACT.invalid, 'Slow down a little, then try again');
    const { error } = await admin.from('round_reactions').insert({ round_id: to, from_round: fromRound, from_player: player.id, hole: await latestHole(admin, to), emoji: r.emoji, body: r.body });
    if (error) throw new Error(error.message);
    return null;
  });
}

'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { normalizeCode } from '@/lib/codes';
import { roundForMe } from '@/lib/casualRoundServer';
import { areLinked, latestHole, otherTourGroups, reactionsFor, tourGroupInfo, type OtherGroup, type Reaction } from '@/lib/otherGroupsServer';
import { reactionInput } from '@/lib/groupReactions';

/** Reactions between groups out together (0084, 0085): an emoji, a needle or a short message. At most 10 a minute. */
type Input = { emoji?: string | null; body?: string | null };
type Admin = ReturnType<typeof createAdminClient>;

const NEEDS_UPDATE = 'Reactions need the latest database update';

async function tooMany(admin: Admin, col: 'from_player' | 'from_group', id: string) {
  const { count, error } = await admin.from('round_reactions').select('id', { count: 'exact', head: true }).eq(col, id).gte('created_at', new Date(Date.now() - 60_000).toISOString());
  if (error) throw new ActionError(ACT.invalid, NEEDS_UPDATE);
  if ((count ?? 0) >= 10) throw new ActionError(ACT.invalid, 'Slow down a little, then try again');
}

const parsed = (input: Input) => {
  const r = reactionInput(input);
  if (!r) throw new ActionError(ACT.invalid, 'Pick a reaction or write up to 60 characters');
  return r;
};

/** From my everyday round to another group out with it. */
export async function sendReaction(fromRound: string, toRound: string, input: Input): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const to = z.string().uuid().parse(toRound);
    const admin = createAdminClient();
    if (!(await roundForMe(admin, fromRound, player.id))) throw new ActionError(ACT.notFound, 'Round not found');
    if (!(await areLinked(admin, fromRound, to))) throw new ActionError(ACT.notFound, 'That group isn’t out with yours');
    const r = parsed(input);
    await tooMany(admin, 'from_player', player.id);
    const { error } = await admin.from('round_reactions').insert({ round_id: to, from_round: fromRound, from_player: player.id, hole: await latestHole(admin, to), emoji: r.emoji, body: r.body });
    if (error) throw new Error(error.message);
    return null;
  });
}

/** A tour group (by its scorecard code). */
async function groupOfCode(admin: Admin, code: string): Promise<{ id: string; round_id: string; scorer_player_id: string | null }> {
  const c = normalizeCode(code);
  if (!c) throw new ActionError(ACT.notFound, 'No group has that code');
  const { data } = await admin.from('groups').select('id, round_id, scorer_player_id').eq('code', c).maybeSingle();
  if (!data) throw new ActionError(ACT.notFound, 'No group has that code');
  return data as { id: string; round_id: string; scorer_player_id: string | null };
}

/** Tour scorecard: the other groups in this round, and the reactions this group got. */
export async function tourNeighbours(code: string): Promise<ActionResult<{ groups: OtherGroup[]; reactions: Reaction[] }>> {
  return toResult(async () => {
    const admin = createAdminClient();
    const g = await groupOfCode(admin, code);
    const [groups, rx] = await Promise.all([otherTourGroups(admin, g.id), reactionsFor(admin, [g.id], 'group_id')]);
    return { groups, reactions: rx.get(g.id) ?? [] };
  });
}

/** Tour scorecard: from this group to another in the same round. The sender is the group (a code, not an account). */
export async function sendTourReaction(code: string, toGroup: string, input: Input): Promise<ActionResult<null>> {
  return toResult(async () => {
    const admin = createAdminClient();
    const g = await groupOfCode(admin, code);
    const to = z.string().uuid().parse(toGroup);
    const { data: t } = await admin.from('groups').select('round_id').eq('id', to).maybeSingle();
    if (!t || (t as { round_id: string }).round_id !== g.round_id || to === g.id) throw new ActionError(ACT.notFound, 'That group isn’t in your round');
    const r = parsed(input);
    await tooMany(admin, 'from_group', g.id);
    const [mine, theirs] = await Promise.all([tourGroupInfo(admin, g.id), tourGroupInfo(admin, to)]);
    const { error } = await admin.from('round_reactions').insert({ group_id: to, from_group: g.id, from_player: g.scorer_player_id, from_label: mine.label.slice(0, 120), hole: theirs.hole, emoji: r.emoji, body: r.body });
    if (error) throw new Error(/column|constraint|null value/i.test(error.message) ? NEEDS_UPDATE : error.message);
    return null;
  });
}

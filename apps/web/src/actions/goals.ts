'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { GOAL_KINDS, kindInfo, type GoalKind } from '@/lib/goals';
import { playerStatRounds } from '@/lib/golfStatsServer';
import { currentValues, loadGoals, todayCentral } from '@/lib/goalsServer';

const goalSchema = z.object({
  kind: z.enum(GOAL_KINDS.map((k) => k.kind) as [GoalKind, ...GoalKind[]]),
  target: z.number().finite(),
  measure: z.enum(['5', '10', '20', 'season']),
  practice: z.boolean(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

const refresh = () => { revalidatePath('/goals'); revalidatePath('/me'); revalidatePath('/stats'); revalidatePath('/trophies'); };

/** Set a goal (private to me). Where I stand now is saved as its starting point for the progress bar. */
export async function addGoal(input: z.input<typeof goalSchema>): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const g = goalSchema.parse(input);
    const k = kindInfo(g.kind);
    if (g.target < k.min || g.target > k.max) throw new ActionError(ACT.invalid, `Pick a target between ${k.min} and ${k.max}.`);
    const today = todayCentral();
    if (g.deadline && g.deadline <= today) throw new ActionError(ACT.invalid, 'Pick a deadline after today, or no deadline.');
    const admin = createAdminClient();
    const { count } = await admin.from('goals').select('id', { count: 'exact', head: true }).eq('player_id', player.id).is('achieved_at', null);
    if ((count ?? 0) >= 12) throw new ActionError(ACT.invalid, 'You have 12 goals going. Finish or remove one first.');
    const now = currentValues(await playerStatRounds(admin, player.id), player.handicap_index === null ? null : Number(player.handicap_index), today)[g.kind] ?? null;
    const target = k.step === 1 ? Math.round(g.target) : Math.round(g.target * 10) / 10;
    const { data, error } = await admin.from('goals').insert({ player_id: player.id, kind: g.kind, target, measure: g.measure, practice: g.practice, deadline: g.deadline, start_value: now }).select('id').single();
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Goals need migration 0080 first');
    refresh();
    return { id: data.id as string };
  });
}

/** Remove one of my goals. */
export async function deleteGoal(id: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { error } = await createAdminClient().from('goals').delete().eq('id', z.string().uuid().parse(id)).eq('player_id', player.id);
    if (error) throw new Error(error.message);
    refresh();
    return null;
  });
}

/** A goal I reached: share it to my feed (on the round that did it) or not now. Asked once, never automatic. */
export async function answerGoal(goalId: string, share: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = z.string().uuid().parse(goalId);
    const admin = createAdminClient();
    const ask = (await loadGoals(admin, player)).asks.find((a) => a.goalId === id);
    if (!ask) throw new ActionError(ACT.notFound, 'That goal isn’t waiting for an answer');
    const { error } = await admin.from('trophy_shares').upsert({ player_id: player.id, round_key: ask.roundKey, moment: ask.id, title: ask.title, detail: ask.detail, shared: z.boolean().parse(share) });
    if (error) throw new Error(error.message);
    refresh();
    revalidatePath('/feed');
    return null;
  });
}


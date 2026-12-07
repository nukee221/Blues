'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { trophyRounds } from '@/lib/trophiesServer';
import { newMoments } from '@/lib/trophies';

/** Share a new record, hole-in-one or eagle to my feed, or say not now (Batch 7 step 5, 0076). Asked, never automatic. */
export async function answerMoment(roundKey: string, moment: string, share: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const key = z.string().max(80).parse(roundKey);
    const id = z.string().max(40).parse(moment);
    const m = newMoments(await trophyRounds(admin, player.id), key).find((x) => x.id === id);
    if (!m) throw new ActionError(ACT.notFound, 'That moment isn’t there any more');
    const { error } = await admin.from('trophy_shares').upsert({ player_id: player.id, round_key: key, moment: id, title: m.title, detail: m.detail, shared: z.boolean().parse(share) });
    if (error) throw new Error(error.message);
    revalidatePath('/trophies');
    revalidatePath('/feed');
    return null;
  });
}

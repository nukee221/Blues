'use server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ACT } from '@/lib/actionCodes';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { requireUser } from '@/lib/auth';
import { roundForMe } from '@/lib/casualRoundServer';
import { centralToday } from '@/lib/home';
import { linkOpen, type FollowedRound } from '@/lib/roundFollow';
import { roundByLink } from '@/lib/roundLinkServer';
import { createAdminClient } from '@/lib/supabase/admin';

/** Let others follow this round by link: on, only the player who started it, on the day; off, anyone in the round. */
export async function setRoundLink(roundId: string, on: boolean): Promise<ActionResult<{ token: string | null }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (!z.boolean().parse(on)) {
      const { error } = await admin.from('round_links').delete().eq('round_id', r.id);
      if (error) throw new Error(error.message);
      return { token: null };
    }
    if (r.created_by !== player.id) throw new ActionError(ACT.invalid, 'Only the player who started the round can let others follow it');
    if (r.finished_at || !linkOpen(r.play_date, centralToday())) throw new ActionError(ACT.invalid, 'Only a round being played today can be followed');
    // Links older than their round's day do nothing: don't keep them.
    await admin.from('round_links').delete().lt('created_at', new Date(Date.now() - 2 * 24 * 3600_000).toISOString());
    // Already on (tapped twice): keep the link that may have been sent.
    const { error } = await admin.from('round_links').upsert({ round_id: r.id, token: randomBytes(24).toString('base64url') }, { onConflict: 'round_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    const { data, error: e2 } = await admin.from('round_links').select('token').eq('round_id', r.id).single();
    if (e2) throw new Error(e2.message);
    return { token: data.token as string };
  });
}

/** The follow page's scores (no sign-in: the token is the key). */
export async function followedRound(token: string): Promise<ActionResult<FollowedRound>> {
  return toResult(async () => {
    const t = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/).safeParse(token);
    const r = t.success ? await roundByLink(createAdminClient(), t.data) : null;
    if (!r) throw new ActionError(ACT.notFound, 'This link is not active');
    return r;
  });
}

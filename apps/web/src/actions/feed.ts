'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { parseFeedItemKey } from '@/lib/feed';

/** Likes and comments on a round in the feed (0066). Service role after the checks here. */
type Admin = ReturnType<typeof createAdminClient>;

/** The item must be a real round of that player. */
async function checkItem(admin: Admin, item: string): Promise<string> {
  const k = parseFeedItemKey(z.string().max(120).parse(item));
  if (!k) throw new ActionError(ACT.notFound, 'Round not found');
  const { data } = k.kind === 'everyday'
    ? await admin.from('casual_round_players').select('id').eq('round_id', k.id).eq('player_id', k.playerId).maybeSingle()
    : await admin.from('group_players').select('group_id').eq('group_id', k.id).eq('player_id', k.playerId).maybeSingle();
  if (!data) throw new ActionError(ACT.notFound, 'Round not found');
  return item;
}

export async function toggleLike(item: string): Promise<ActionResult<{ liked: boolean }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const key = await checkItem(admin, item);
    const { data: had } = await admin.from('feed_likes').select('item').eq('item', key).eq('player_id', player.id).maybeSingle();
    if (had) {
      await admin.from('feed_likes').delete().eq('item', key).eq('player_id', player.id);
      return { liked: false };
    }
    const { error } = await admin.from('feed_likes').insert({ item: key, player_id: player.id });
    if (error && error.code !== '23505') throw new Error(error.message);
    return { liked: true };
  });
}

/** Comment on a round (1–500 characters; at most 10 a minute). */
export async function addComment(item: string, body: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const text = z.string().trim().min(1, 'Write something first').max(500, 'That comment is too long (500 characters at most)').parse(body);
    const admin = createAdminClient();
    const key = await checkItem(admin, item);
    const { count } = await admin.from('feed_comments').select('id', { count: 'exact', head: true }).eq('player_id', player.id).gte('created_at', new Date(Date.now() - 60_000).toISOString());
    if ((count ?? 0) >= 10) throw new ActionError(ACT.invalid, 'Slow down a little, then try again');
    const { error } = await admin.from('feed_comments').insert({ item: key, player_id: player.id, body: text });
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Delete a comment: your own, one on your round, or any as a commissioner. */
export async function deleteComment(commentId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data } = await admin.from('feed_comments').select('id, item, player_id').eq('id', z.string().uuid().parse(commentId)).maybeSingle();
    if (!data) return null;
    const owner = parseFeedItemKey(data.item)?.playerId;
    if (data.player_id !== player.id && owner !== player.id && !player.is_commissioner) throw new ActionError(ACT.invalid, 'You can only delete your own comments');
    const { error } = await admin.from('feed_comments').delete().eq('id', data.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

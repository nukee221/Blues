import type { SupabaseClient } from '@supabase/supabase-js';
import type { Pusher } from '@/lib/push';
import { withLeft } from '@/lib/leftEarlyServer';
import { followersOf, notifyPlayers } from '@/lib/notify';
import { chatText, followRoundText } from '@/lib/notifyText';

/** A new league chat post: everyone on the tour except the author (store apps, 2026-12-14). */
export async function notifyChatPost(admin: SupabaseClient, pusher: Pusher | null, author: { id: string; name: string }, body: string): Promise<void> {
  if (!pusher) return;
  const { data } = await admin.from('players').select('id').eq('on_tour', true).neq('id', author.id);
  const text = chatText(author.name, body);
  await notifyPlayers(admin, pusher, 'chat', ((data ?? []) as { id: string }[]).map((p) => ({ playerId: p.id, ...text, url: '/chat' })));
}

/** Rounds of fewer holes than this don't go out to followers (an abandoned card). */
const MIN_HOLES = 9;

/** An everyday round marked finished: followers of each player on the card hear their score (not practice rounds). */
export async function notifyRoundFinished(admin: SupabaseClient, pusher: Pusher | null, roundId: string): Promise<void> {
  if (!pusher) return;
  const { data: round } = await admin.from('casual_rounds').select('id, tee_id, practice, finished_at').eq('id', roundId).maybeSingle();
  if (!round || round.practice || !round.finished_at) return;
  const { data: rows } = await withLeft((x) => admin.from('casual_round_players').select(`id, player_id${x}` as string).eq('round_id', roundId));
  const mine = ((rows ?? []) as { id: string; player_id: string | null; left_after_hole?: number | null }[]).filter((r) => r.player_id);
  if (mine.length === 0) return;
  const { data: scores } = await admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', mine.map((r) => r.id));
  const { data: tee } = await admin.from('tees').select('course_id').eq('id', round.tee_id).maybeSingle();
  const { data: course } = tee?.course_id ? await admin.from('courses').select('name').eq('id', tee.course_id).maybeSingle() : { data: null };
  const { data: people } = await admin.from('players').select('id, name').in('id', mine.map((r) => r.player_id!));
  const nameOf = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const totals = new Map<string, number>();
  for (const r of mine) {
    if (r.left_after_hole != null) continue; // left early: not a finished round
    const card = ((scores ?? []) as { round_player_id: string; gross: number | null }[]).filter((s) => s.round_player_id === r.id && s.gross != null);
    if (card.length >= MIN_HOLES) totals.set(r.player_id!, card.reduce((sum, s) => sum + Number(s.gross), 0));
  }
  const onCard = new Set(mine.map((r) => r.player_id!));
  const fans = (await followersOf(admin, [...totals.keys()])).filter((f) => !onCard.has(f.follower_id));
  const courseName = (course?.name as string | undefined) ?? 'the course';
  await notifyPlayers(admin, pusher, 'follows', fans.map((f) => ({
    playerId: f.follower_id,
    ...followRoundText(nameOf.get(f.followee_id) ?? 'A player you follow', courseName, totals.get(f.followee_id)!),
    url: `/rounds/${roundId}`,
  })));
}

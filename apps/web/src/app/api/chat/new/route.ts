import { NextResponse } from 'next/server';
import { getCurrentPlayer } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/**
 * The chat tab's dot: whether anything was posted (by someone else) since the player last opened the chat.
 * A plain request, not a server action (Dec 2026): Next queues server actions with page changes, so a tab tapped while
 * the check ran threw it away and reloaded the whole page afterwards, losing the tab pages loaded in the background.
 */
export async function GET() {
  const me = await getCurrentPlayer();
  const player = me?.player;
  if (!player || player.on_tour === false) return NextResponse.json({ new: false });
  const admin = createAdminClient();
  const { data: read } = await admin.from('chat_reads').select('last_read_at').eq('player_id', player.id).maybeSingle();
  // Everyone's messages and my own private notes (0032), not my own posts.
  let q = admin.from('chat_messages').select('id', { count: 'exact', head: true }).is('deleted_at', null).or(`author_id.is.null,author_id.neq.${player.id}`).or(`for_player_id.is.null,for_player_id.eq.${player.id}`);
  if (read?.last_read_at) q = q.gt('created_at', read.last_read_at as string);
  const { count, error } = await q;
  if (error) return NextResponse.json({ new: false }, { status: 500 });
  return NextResponse.json({ new: (count ?? 0) > 0 }, { headers: { 'cache-control': 'no-store' } });
}

import { NextResponse } from 'next/server';
import { getCurrentPlayer } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { roundsInPlay } from '@/lib/inPlayServer';

export const dynamic = 'force-dynamic';

/**
 * The round I'm in the middle of, for the "Round in play · Back to it" bar above the tabs (Stephen, Dec 2026). A plain
 * request, not a server action, so it never holds up a page change (see /api/chat/new). Includes rounds someone else
 * started with me in them.
 */
export async function GET() {
  const me = await getCurrentPlayer();
  const none = NextResponse.json(null, { headers: { 'cache-control': 'no-store' } });
  if (!me?.player) return none;
  const [r] = await roundsInPlay(createAdminClient(), me.player.id);
  if (!r) return none;
  return NextResponse.json({ href: r.href, course: r.course }, { headers: { 'cache-control': 'no-store' } });
}

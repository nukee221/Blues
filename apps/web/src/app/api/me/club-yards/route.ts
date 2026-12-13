import { NextResponse } from 'next/server';
import { getCurrentPlayer } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { myClubYards } from '@/lib/bagServer';

export const dynamic = 'force-dynamic';

/**
 * My club yards for the club suggestions on the scorecard GPS box and hole map (0094). A plain request, not a server
 * action, so it never holds up a page change (see /api/chat/new). Signed out: null.
 */
export async function GET() {
  const me = await getCurrentPlayer();
  if (!me?.player) return NextResponse.json(null, { headers: { 'cache-control': 'no-store' } });
  return NextResponse.json(await myClubYards(createAdminClient(), me.player.id), { headers: { 'cache-control': 'no-store' } });
}

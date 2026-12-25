import type { Metadata } from 'next';
import { followedRound } from '@/actions/roundLink';
import { ACT } from '@/lib/actionCodes';
import { APP_NAME } from '@/lib/brand';
import FollowLive from './FollowLive';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: `Live round · ${APP_NAME}`, robots: { index: false, follow: false }, referrer: 'no-referrer' };

/** Follow a live everyday round (no sign-in; the token in the link is the key). */
export default async function FollowPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await followedRound(token);
  if (!r.ok && r.code !== ACT.notFound) throw new Error(r.error);
  return <FollowLive token={token} initial={r.ok ? r.data : null} />;
}

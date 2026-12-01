import { notFound } from 'next/navigation';
import { getTvBoard } from '@/actions/leaderboard';
import TvBoardLive from './TvBoardLive';

export const dynamic = 'force-dynamic';

/** Full-screen leaderboard for a TV (no sign-in; the token in the link is the key). */
export default async function TvPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await getTvBoard(token);
  if (!r.ok) notFound();
  return <TvBoardLive token={token} initial={r.data} />;
}

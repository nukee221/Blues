import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { watchOpen } from '@/lib/watch';
import { getCurrentSpectator } from '@/lib/spectators';
import WatchClosed from '../WatchClosed';
import JoinForm from './JoinForm';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Spectator account · Huntsville Golf Tour', robots: { index: false, follow: false } };

/** Make a spectator account (or sign back in to one). */
export default async function WatchJoin() {
  if (!(await watchOpen())) return <WatchClosed />;
  if (await getCurrentSpectator()) redirect('/watch');
  return (
    <div className="space-y-5">
      <Link href="/watch" className="inline-flex min-h-[44px] items-center text-sm text-silver-300">← All events</Link>
      <div>
        <p className="eyebrow text-gold-400">Spectators</p>
        <h1 className="display mt-2 text-5xl">Spectator <span className="text-gold-grad">account</span></h1>
        <p className="mt-2 text-silver-300">Follow players on any phone. Spectators watch the leaderboards, tee sheets and standings; they can&rsquo;t sign up for events or keep score. Already have one? Enter the same email to sign back in.</p>
      </div>
      <JoinForm />
      <p className="text-sm text-silver-300">On the tour? <Link href="/login" className="font-semibold text-gold-400 underline">Sign in as a player</Link>.</p>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import { watchOpen } from '@/lib/watch';
import { pickCurrentSeason } from '@/lib/standings';
import { formatRoundDate } from '@/lib/time';
import WatchClosed from './WatchClosed';
import WatchAccountBar from './WatchAccountBar';
import { getCurrentSpectator } from '@/lib/spectators';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Watch · Huntsville Golf Tour', robots: { index: false, follow: false } };

const STATUS: Record<string, string> = { published: 'Open for sign-up', registration_closed: 'Coming up', in_progress: 'Live now', final: 'Final', cancelled: 'Cancelled' };

/** Spectators' home (no sign-in): this season's events and the standings. */
export default async function WatchHome() {
  if (!(await watchOpen())) return <WatchClosed />;
  const admin = createAdminClient();
  const spectator = await getCurrentSpectator();
  const { data: seasons } = await admin.from('seasons').select('id, year').order('year', { ascending: false });
  const season = pickCurrentSeason((seasons ?? []) as { id: string; year: number }[]);
  const { data: events } = season
    ? await admin.from('events').select('id, name, status, rounds(play_date)').eq('season_id', season.id).neq('status', 'draft')
    : { data: [] };
  const list = ((events ?? []) as { id: string; name: string; status: string; rounds: { play_date: string | null }[] }[])
    .map((e) => ({ ...e, date: e.rounds.map((r) => r.play_date).filter((d): d is string => !!d).sort()[0] ?? null }))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  return (
    <div className="space-y-5">
      <WatchAccountBar spectator={spectator} />
      <div>
        <p className="eyebrow text-gold-400">Follow the tour</p>
        <h1 className="display mt-2 text-5xl">
          <span className="text-gold-grad">{season?.year ?? ''}</span> Season
        </h1>
        <p className="mt-2 text-sm text-silver-300">Live leaderboards and tee times. Tap ☆ on a leaderboard to follow a player.</p>
      </div>
      <Link href="/watch/standings" className="btn-red w-full">Season standings</Link>
      {list.length === 0 ? (
        <p className="text-silver-300">No events yet.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((e) => (
            <li key={e.id}>
              <Link href={`/watch/${e.id}`} className="row-card flex min-h-[64px] items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <span className="block truncate text-lg font-bold">{e.name}</span>
                  <span className="block text-sm text-silver-300">{e.date ? formatRoundDate(e.date) : 'Date TBA'}</span>
                </span>
                <span className={`shrink-0 font-label text-sm font-semibold uppercase tracking-wider ${e.status === 'in_progress' ? 'text-gold-400' : 'text-silver-300'}`}>{STATUS[e.status] ?? ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

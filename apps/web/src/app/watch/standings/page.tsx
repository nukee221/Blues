import Link from 'next/link';
import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import { getWatchStandings } from '@/actions/points';
import StandingsTable from '@/components/StandingsTable';
import { pickCurrentSeason } from '@/lib/standings';
import { watchOpen } from '@/lib/watch';
import WatchClosed from '../WatchClosed';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Standings · Huntsville Golf Tour', robots: { index: false, follow: false } };

/** Spectators' season standings (no sign-in). */
export default async function WatchStandings() {
  if (!(await watchOpen())) return <WatchClosed />;
  const { data: seasons } = await createAdminClient().from('seasons').select('id, year').order('year', { ascending: false });
  const season = pickCurrentSeason((seasons ?? []) as { id: string; year: number }[]);
  const result = season ? await getWatchStandings(season.id) : null;
  return (
    <div className="space-y-4">
      <Link href="/watch" className="inline-flex min-h-[44px] items-center text-sm text-silver-300">← All events</Link>
      <div>
        <p className="eyebrow text-gold-400">Season points race</p>
        <h1 className="display mt-2 text-5xl"><span className="text-gold-grad">{season?.year ?? ''}</span> Standings</h1>
      </div>
      <p className="text-sm text-silver-300">Points from final events. The top 8 qualify for the Season Championship.</p>
      {result?.ok ? <StandingsTable rows={result.data} me={null} watch /> : <p className="text-silver-300">No standings yet.</p>}
    </div>
  );
}

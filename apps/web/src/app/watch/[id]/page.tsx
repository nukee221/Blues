import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { getWatchEvent, getWatchRound } from '@/actions/leaderboard';
import EventLive from '@/app/events/[id]/leaderboard/EventLive';
import Live from '@/app/events/[id]/leaderboard/Live';
import { bracketRoundIds } from '@/lib/bracketRounds';
import { watchOpen } from '@/lib/watch';
import WatchClosed from '../WatchClosed';
import WatchAccountBar from '../WatchAccountBar';
import { getCurrentSpectator } from '@/lib/spectators';
import { getSpectatorFollows } from '@/actions/watch';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Leaderboard · Huntsville Golf Tour', robots: { index: false, follow: false } };

/** Spectators' event page (no sign-in): the live leaderboard (Total and each round) and a link to the tee sheet. */
export default async function WatchEvent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ round?: string }> }) {
  if (!(await watchOpen())) return <WatchClosed />;
  const { id } = await params;
  const { round } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: event } = await admin.from('events').select('id, name, status, format').eq('id', id).maybeSingle();
  if (!event || event.status === 'draft') notFound();
  const { data: roundRows } = await admin.from('rounds').select('id, round_number, kind, cancelled_at').eq('event_id', id).eq('kind', 'stroke');
  const matchRounds = await bracketRoundIds(admin as never, id);
  const rounds = [...(roundRows ?? [])].filter((r) => !matchRounds.has(r.id) && !r.cancelled_at).sort((a, b) => a.round_number - b.round_number);
  const spectator = await getCurrentSpectator();
  const saved = spectator ? await getSpectatorFollows() : null;
  const account = saved?.ok ? saved.data : spectator ? [] : null;
  const header = (
    <div className="space-y-3">
      <WatchAccountBar spectator={spectator} />
      <div>
      <Link href="/watch" className="inline-flex min-h-[44px] items-center text-sm text-silver-300">← All events</Link>
      <h1 className="display mt-1 text-4xl">{event.name}</h1>
      </div>
    </div>
  );
  const teeSheet = <Link href={`/watch/${id}/tee-sheet`} className="btn-red w-full">Tee sheet</Link>;
  if (rounds.length === 0 || event.format === 'ryder_cup') {
    return (
      <div className="space-y-4">
        {header}
        <p className="text-silver-300">This event has no stroke-play leaderboard to show here.</p>
        {teeSheet}
      </div>
    );
  }
  const multi = rounds.length > 1;
  const showTotal = multi && (round === undefined || round === 'total');
  const chosen = rounds.find((r) => String(r.round_number) === round) ?? rounds[rounds.length - 1]!;
  const result = showTotal ? null : await getWatchRound(chosen.id);
  const total = showTotal ? await getWatchEvent(id) : null;
  const tab = (active: boolean) =>
    `flex min-h-[44px] items-center rounded-lg px-4 font-label font-semibold uppercase tracking-wider ${active ? 'bg-gold-400 text-navy-950' : 'border border-white/20 text-silver-300'}`;
  return (
    <div className="space-y-4">
      {header}
      <p className="eyebrow text-gold-400">{showTotal ? 'Event leaderboard' : `Round ${chosen.round_number} leaderboard`}</p>
      {multi && (
        <nav aria-label="Rounds" className="flex flex-wrap gap-2">
          <Link href={`/watch/${id}?round=total`} aria-current={showTotal ? 'page' : undefined} className={tab(showTotal)}>Total</Link>
          {rounds.map((r) => (
            <Link key={r.id} href={`/watch/${id}?round=${r.round_number}`} aria-current={!showTotal && r.id === chosen.id ? 'page' : undefined} className={tab(!showTotal && r.id === chosen.id)}>
              Round {r.round_number}
            </Link>
          ))}
        </nav>
      )}
      {total?.ok ? (
        <EventLive eventId={id} initial={total.data} watch account={account} />
      ) : result?.ok ? (
        <Live key={chosen.id} roundId={chosen.id} initial={result.data} watch account={account} />
      ) : (
        <p className="text-silver-300">No scores yet.</p>
      )}
      {teeSheet}
    </div>
  );
}

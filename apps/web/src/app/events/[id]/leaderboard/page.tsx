import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { getEventLeaderboard, getRoundLeaderboard } from '@/actions/leaderboard';
import EventLive from './EventLive';
import Live from './Live';
import { bracketRoundIds } from '@/lib/bracketRounds';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function LeaderboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ round?: string }>;
}) {
  const t = await getT();
  await requireTourPlayer();
  const { id } = await params;
  const { round } = await searchParams;
  // User-scoped client: RLS makes drafts invisible (-> 404).
  const supabase = await createServerClient();
  // Match-play bracket matches have their own rounds; they show on the bracket, not as stroke boards.
  const [{ data: event }, { data: roundRows }, matchRounds] = await Promise.all([
    supabase.from('events').select('id, name').eq('id', id).maybeSingle(),
    supabase.from('rounds').select('id, round_number, cancelled_at').eq('event_id', id),
    bracketRoundIds(supabase, id),
  ]);
  if (!event) notFound();
  const rounds = [...(roundRows ?? [])].filter((r) => !matchRounds.has(r.id) && !r.cancelled_at).sort((a, b) => a.round_number - b.round_number);
  if (rounds.length === 0) notFound();

  const multi = rounds.length > 1;
  // Events with two or more rounds open on the Total board (each round still has its own tab).
  const showTotal = multi && (round === undefined || round === 'total');
  let chosen = rounds.find((r) => String(r.round_number) === round);
  if (!chosen) {
    // Default: the latest round that has scores, else round 1 (one read: each group with at most one of its scores).
    const { data: groups } = await supabase
      .from('groups')
      .select('round_id, scores(id)')
      .in('round_id', rounds.map((r) => r.id))
      .limit(1, { referencedTable: 'scores' });
    const scored = new Set(((groups ?? []) as { round_id: string; scores: { id: string }[] | null }[]).filter((g) => (g.scores ?? []).length > 0).map((g) => g.round_id));
    chosen = [...rounds].reverse().find((r) => scored.has(r.id)) ?? rounds[0]!;
  }

  const result = showTotal ? null : await getRoundLeaderboard(chosen.id);
  if (result && !result.ok) notFound();
  const total = showTotal ? await getEventLeaderboard(id) : null;
  if (total && !total.ok) notFound();

  const tab = (active: boolean) =>
    `flex min-h-[44px] items-center rounded-lg px-4 font-label font-semibold uppercase tracking-wider ${active ? 'bg-gold-400 text-navy-950' : 'border border-white/20 text-silver-300'}`;
  return (
    <div className="space-y-4">
      <div>
        <Link href={`/events/${id}`} className="inline-flex min-h-[44px] items-center text-sm text-silver-300 underline-offset-2 hover:underline">
          {t("← Back to event")}
        </Link>
        <p className="eyebrow text-gold-400">{showTotal ? t("Event leaderboard") : t('Round {n} leaderboard', { n: chosen.round_number })}</p>
        <h1 className="display mt-2 text-4xl">{event.name}</h1>
      </div>
      {multi && (
        <nav aria-label={t("Rounds")} className="flex flex-wrap gap-2">
          <Link href={`/events/${id}/leaderboard?round=total`} aria-current={showTotal ? 'page' : undefined} className={tab(showTotal)}>
            {t("Total")}
          </Link>
          {rounds.map((r) => (
            <Link
              key={r.id}
              href={`/events/${id}/leaderboard?round=${r.round_number}`}
              aria-current={!showTotal && r.id === chosen.id ? 'page' : undefined}
              className={tab(!showTotal && r.id === chosen.id)}
            >
              Round {r.round_number}
            </Link>
          ))}
        </nav>
      )}
      {total?.ok ? (
        <EventLive eventId={id} initial={total.data} />
      ) : result?.ok ? (
        <Live key={chosen.id} roundId={chosen.id} initial={result.data} />
      ) : null}
    </div>
  );
}

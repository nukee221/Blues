import { formatRoundDate } from '@/lib/time';
import { formatHandicap } from '@/lib/handicapFormat';
import { MIN_ROUNDS, type LeagueHandicap } from '@/lib/leagueHandicap';

/** The League handicap and the scores behind it (my rounds; a club admin looking at a member, with `who`). */
export default function LeagueHandicapCard({ league, who }: { league: LeagueHandicap; who?: string }) {
  const your = who ? `${who}'s` : 'your';
  return (
  <section className="card-dark space-y-2 p-4" aria-labelledby="league-hcp" data-testid="league-handicap-card">
    <div className="flex items-baseline justify-between gap-3">
      <h2 id="league-hcp" className="eyebrow text-silver-300">League handicap</h2>
      <span className="display text-4xl">{league.value !== null ? formatHandicap(league.value) : '—'}</span>
    </div>
    <p className="text-sm text-silver-300">
      {league.value !== null
        ? `Average of ${your} best ${league.usedCount} of the last ${Math.min(20, league.counted)} scores, from tour and everyday rounds (World Handicap System math). Not a USGA Handicap Index.`
        : `${who ? `${who} needs` : 'You need'} ${MIN_ROUNDS} scores; ${who ? 'has' : 'you have'} ${league.counted}. Finish 18 holes (or two 9s) in tour or everyday rounds.`}
    </p>
    {(league.differentials.length > 0 || (league.skipped?.length ?? 0) > 0) && (
      <details>
        <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-gold-400">Scores used</summary>
        <ul className="divide-y divide-white/10 text-sm">
          {league.differentials.map((d) => (
            <li key={d.keys.join()} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{d.label}</span>
                <span className="block text-silver-300">{formatRoundDate(d.date)}{d.nine ? ' · 9 holes' : ''}</span>
                {d.detail && (
                  <span className="block text-xs text-silver-300" data-testid="hcp-detail">
                    {d.detail.map((x) => `Score ${x.gross}${x.adjusted !== x.gross ? ` (${x.adjusted} adjusted)` : ''} · ${x.tee}`).join(' + ')}
                  </span>
                )}
              </span>
              <span className={d.used ? 'font-semibold text-gold-400' : 'text-silver-300'}>{d.value.toFixed(1)}{d.used ? ' ★' : ''}</span>
            </li>
          ))}
        </ul>
        {league.skipped && league.skipped.length > 0 && (
          <div className="pt-2" data-testid="hcp-skipped">
            <p className="text-sm font-semibold">Not counted</p>
            <ul className="divide-y divide-white/10 text-sm">
              {league.skipped.map((k) => (
                <li key={k.key} className="py-2">
                  <span className="block truncate">{k.label} · {formatRoundDate(k.date)}</span>
                  <span className="block text-xs text-silver-300">{k.tee}: {k.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="pt-1 text-xs text-silver-300">★ counts. Each score: (adjusted score − course rating) × 113 ÷ slope, with each hole capped at net double bogey.</p>
      </details>
    )}
  </section>
  );
}

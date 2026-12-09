import Link from 'next/link';
import { clubLabel } from '@/lib/bag';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { playerStats } from '@/lib/golfStatsServer';
import { formatShortDate } from '@/lib/time';
import { toParText } from '@/lib/casualRound';
import { PENALTY_TYPES } from '@/lib/golfStats';
import { loadGoals } from '@/lib/goalsServer';
import GoalsCard from '@/components/GoalsCard';
import ExportPanel from '@/components/ExportPanel';

export const dynamic = 'force-dynamic';

const show = (x: number | null, suffix = '') => (x === null ? '—' : `${x}${suffix}`);
const ratio = (r: { made: number; tries: number }) => (r.tries ? `${Math.round((r.made / r.tries) * 100)}% (${r.made}/${r.tries})` : '—');

function Tile({ label, value, note, small }: { label: string; value: string; note?: string; small?: boolean }) {
  return (
    <div className="row-card p-3">
      <p className="eyebrow text-[10px] text-silver-400">{label}</p>
      <p className={`display ${small ? 'text-2xl' : 'text-3xl'} whitespace-nowrap text-white`}>{value}</p>
      {note && <p className="text-xs text-silver-300">{note}</p>}
    </div>
  );
}

/** My stats (Batch 6 step 6): scoring from tour and everyday rounds; putts, fairways, greens etc. from everyday rounds. */
export default async function StatsPage() {
  const { player } = await requireUser();
  const admin = createAdminClient();
  const [s, goals] = await Promise.all([playerStats(admin, player.id), loadGoals(admin, player)]);
  const t = s.trend;
  const trendText =
    t.recent === null || t.before === null ? null
      : t.recent < t.before ? `Improving: last 5 rounds ${toParText(t.recent)} per 18, before that ${toParText(t.before)}`
        : t.recent > t.before ? `Last 5 rounds ${toParText(t.recent)} per 18, before that ${toParText(t.before)}`
          : `Steady at ${toParText(t.recent)} per 18`;
  return (
    <div className="space-y-5">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Tour and everyday rounds</p>
        <h1 className="display text-4xl">My stats</h1>
        <p className="text-silver-300">{s.rounds ? `${s.rounds} finished round${s.rounds === 1 ? '' : 's'}.` : 'No finished rounds yet.'} Putts, fairways, greens and the rest come from everyday rounds where you tapped them in. Practice rounds count here only.</p>
      </div>

      <ExportPanel href="/stats/export" title="Export all my rounds" testId="export-all" />
      {goals.ready && <GoalsCard goals={goals.goals} suggestion={goals.suggestions[0] ?? null} />}

      {s.rounds > 0 && (
        <>
          <section aria-label="Scoring" className="space-y-2">
            <h2 className="eyebrow text-silver-300">Scoring</h2>
            <div className="grid grid-cols-2 gap-3">
              <Tile label="Average 18" value={show(s.avg18)} note={s.avgToPar18 !== null ? `${toParText(s.avgToPar18)} per 18 holes` : undefined} />
              <Tile label="Par 3 / 4 / 5" value={`${show(s.byPar[3])} / ${show(s.byPar[4])} / ${show(s.byPar[5])}`} note="Average score" small />
            </div>
            {trendText && <p className="text-sm font-semibold text-white" data-testid="stats-trend">{trendText}</p>}
            <dl className="row-card grid grid-cols-5 gap-1 p-3 text-center" aria-label="Per 18 holes">
              {([['Eagles', s.perRound.eagles], ['Birdies', s.perRound.birdies], ['Pars', s.perRound.pars], ['Bogeys', s.perRound.bogeys], ['Double+', s.perRound.doubles]] as const).map(([k, v]) => (
                <div key={k}><dt className="text-[11px] text-silver-400">{k}</dt><dd className="display text-xl">{show(v)}</dd></div>
              ))}
            </dl>
            <p className="text-xs text-silver-400">Per 18 holes.</p>
          </section>

          <section aria-label="Game stats" className="space-y-2">
            <h2 className="eyebrow text-silver-300">Your game{s.statRounds ? ` · ${s.statRounds} round${s.statRounds === 1 ? '' : 's'} with stats` : ''}</h2>
            {s.statRounds === 0 ? (
              <p className="text-silver-300">Tap putts, fairways and the rest under your score in an everyday round (“My stats” on the card).</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Tile label="Putts per round" value={show(s.puttsPerRound)} note={s.threePuttPct !== null ? `${s.threePuttPct}% three-putts` : undefined} />
                <Tile label="Greens in regulation" value={show(s.girPct, '%')} />
                <Tile label="Fairways hit" value={show(s.firPct, '%')} note={s.firPct !== null ? `Missed left ${s.missLeftPct}% · right ${s.missRightPct}%${s.missShortPct || s.missLongPct ? ` · short ${s.missShortPct}% · long ${s.missLongPct}%` : ''}` : undefined} />
                <Tile label="Penalties per round" value={show(s.penaltiesPerRound)} />
                <Tile label="Up & down" value={ratio(s.scrambling).split(' ')[0]!} note={s.scrambling.tries ? `${s.scrambling.made} of ${s.scrambling.tries} missed greens` : undefined} />
                <Tile label="Sand saves" value={ratio(s.sandSaves).split(' ')[0]!} note={s.sandSaves.tries ? `${s.sandSaves.made} of ${s.sandSaves.tries} greenside bunkers` : undefined} />
                {s.greenMiss.holes > 0 && <Tile label="Greens missed" value={`${s.greenMiss.holes}`} small note={`Left ${s.greenMiss.left}% · right ${s.greenMiss.right}% · short ${s.greenMiss.short}% · long ${s.greenMiss.long}%`} />}
                {s.fairwayBunkers + s.greensideBunkers > 0 && <Tile label="Bunkers" value={`${s.fairwayBunkers} / ${s.greensideBunkers}`} small note="Fairway / greenside" />}
              </div>
            )}
            {Object.values(s.penaltyTypes).some((n) => n > 0) && (
              <p className="text-sm text-silver-300" data-testid="penalty-types">
                Penalties: {PENALTY_TYPES.filter((t) => s.penaltyTypes[t.key] > 0).map((t) => `${t.label} ${s.penaltyTypes[t.key]}`).join(' · ')}
              </p>
            )}
          </section>

          {s.byTeeClub.length > 0 && (
            <section aria-label="Off the tee" className="space-y-2">
              <h2 className="eyebrow text-silver-300">Off the tee</h2>
              <table className="w-full text-sm" aria-label="By club off the tee">
                <thead className="text-left text-[11px] uppercase tracking-wider text-silver-400">
                  <tr><th className="py-1 font-semibold">Club</th><th className="text-right font-semibold">Tee shots</th><th className="text-right font-semibold">Fairways</th><th className="text-right font-semibold">Hole to par</th></tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {s.byTeeClub.map((r) => (
                    <tr key={r.club}><td className="py-2 font-semibold">{clubLabel(r.club)}</td><td className="text-right">{r.shots}</td><td className="text-right">{r.fairways ? `${r.firPct}%` : '—'}</td><td className="text-right">{r.toPar === null ? '—' : `${r.toPar > 0 ? '+' : ''}${r.toPar.toFixed(2)}`}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-silver-400">Fairways: par 4s and 5s where you tapped the fairway. Hole to par: your average on holes you teed off with that club. <Link href="/me/bag" className="text-gold-400 underline">My bag</Link></p>
            </section>
          )}

          {s.firstPuttAvg !== null && (
            <section aria-label="Putting" className="space-y-2">
              <h2 className="eyebrow text-silver-300">Putting</h2>
              <div className="grid grid-cols-2 gap-3">
                <Tile label="First putt" value={`${s.firstPuttAvg} ft`} note="Average length" small />
                <Tile label="Putts made" value={s.madePuttAvg !== null ? `${s.madePuttAvg} ft` : '—'} note={s.longestMade !== null ? `Average · longest ${s.longestMade} ft` : 'Average'} small />
              </div>
              <table className="w-full text-sm" aria-label="By first putt length">
                <thead className="text-left text-[11px] uppercase tracking-wider text-silver-400">
                  <tr><th className="py-1 font-semibold">First putt</th><th className="text-right font-semibold">Holes</th><th className="text-right font-semibold">1-putt</th><th className="text-right font-semibold">3-putt</th></tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {s.byFirstPutt.filter((r) => r.holes > 0).map((r) => (
                    <tr key={r.label}><td className="py-2 font-semibold">{r.label}</td><td className="text-right">{r.holes}</td><td className="text-right">{show(r.onePuttPct, '%')}</td><td className="text-right">{show(r.threePuttPct, '%')}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section aria-label="Recent rounds" className="space-y-2">
            <h2 className="eyebrow text-silver-300">Last {s.lines.length} round{s.lines.length === 1 ? '' : 's'}</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-silver-400">
                <tr><th className="py-1 font-semibold">Round</th><th className="text-right font-semibold">Score</th><th className="text-right font-semibold">Putts</th><th className="text-right font-semibold">FIR</th><th className="text-right font-semibold">GIR</th></tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {s.lines.map((l) => (
                  <tr key={l.key}>
                    <td className="max-w-0 py-2"><span className="block truncate font-semibold">{l.label}</span><span className="block text-xs text-silver-300">{formatShortDate(l.date)}{l.holes === 9 ? ' · 9 holes' : ''}</span></td>
                    <td className="text-right"><span className="font-semibold">{l.gross}</span> <span className="text-silver-300">{toParText(l.toPar)}</span></td>
                    <td className="text-right">{show(l.putts)}</td>
                    <td className="text-right">{show(l.firPct, '%')}</td>
                    <td className="text-right">{show(l.girPct, '%')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

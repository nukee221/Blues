import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { clubAccess, getWeeklyGame, seasonWeeks, todayCentral, weekView } from '@/lib/weeklyGameServer';
import { WEEKDAYS, dayText, gameDay, moneyList, payoutText } from '@/lib/weeklyGame';
import { netText } from '@/lib/handicapAllowance';
import { toParText } from '@/lib/casualRound';
import { money } from '@/lib/games/settle';
import ActionButton from '@/components/ActionButton';
import { signUpWeekly, stopWeeklyGame } from '@/actions/weeklyGames';

export const dynamic = 'force-dynamic';

const signed = (c: number) => (c === 0 ? '$0' : `${c > 0 ? '+' : '−'}${money(c)}`);

/** A club weekly money game: this week's sign-ups and pot, the results across every group, past weeks, the season money list. */
export default async function WeeklyGamePage({ params, searchParams }: { params: Promise<{ id: string; gameId: string }>; searchParams: Promise<{ date?: string }> }) {
  const { player } = await requireUser();
  const { id, gameId } = await params;
  const { date: asked } = await searchParams;
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(gameId).success) notFound();
  const admin = createAdminClient();
  const access = await clubAccess(admin, id, player);
  const g = access ? await getWeeklyGame(admin, gameId) : null;
  if (!access || !g || g.clubId !== id) notFound();
  const today = todayCentral();
  const thisWeek = gameDay(g.weekday, today);
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : thisWeek;
  const current = date === thisWeek && g.active;
  const [w, season] = await Promise.all([weekView(admin, g, date), seasonWeeks(admin, g, today)]);
  const r = w.result;
  const inIt = w.signups.some((s) => s.playerId === player.id);
  const canEdit = g.active && (g.createdBy === player.id || access.isAdmin);
  const nameOf = new Map(r.lines.map((l) => [l.id, l.name]));
  const skinsWon = r.skins.filter((s) => s.winner);
  const money_ = moneyList(season.map((x) => ({ buyInCents: g.buyInCents, lines: x.result.lines })));
  const past = season.filter((x) => x.date !== thisWeek);
  const live = date >= today;
  const planSkins = g.payout === 'both' ? Math.round((r.pot * g.skinsShare) / 100) : 0;
  return (
    <div className="space-y-6">
      <Link href={`/clubs/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {access.club.name}</Link>
      <div>
        <p className="eyebrow text-gold-400">Weekly money game{g.active ? '' : ' · stopped'}</p>
        <h1 className="display text-4xl">{g.name}</h1>
        <p className="text-silver-300">Every {WEEKDAYS[g.weekday]} · {g.courseName}</p>
        <p className="text-sm text-silver-300" data-testid="weekly-rules">
          {g.buyInCents ? `${money(g.buyInCents)} buy-in` : 'No buy-in'} · {payoutText(g)} · {g.counts === 'net' ? netText(g) : 'gross'}
        </p>
      </div>

      <section aria-labelledby="week" className="card-dark space-y-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="week" className="eyebrow text-gold-400">{current ? 'This week' : 'Week of'} · {dayText(date)}</h2>
          {!current && <Link href={`/clubs/${id}/weekly/${g.id}`} className="text-sm text-silver-300 underline">This week</Link>}
        </div>
        <p className="font-semibold" data-testid="weekly-pot">{w.signups.length} in · {money(r.pot)} pot{planSkins && planSkins < r.pot ? ` (${money(planSkins)} skins, ${money(r.pot - planSkins)} places)` : ''}</p>
        {current && (
          <div className="space-y-2">
            {inIt ? (
              <div className="flex items-center gap-2">
                <span className="flex-1 font-semibold text-gold-400">You’re in.</span>
                {!w.teedOff.has(player.id) && <ActionButton action={signUpWeekly.bind(null, g.id, false)} kind="plain">Drop out</ActionButton>}
              </div>
            ) : (
              <ActionButton action={signUpWeekly.bind(null, g.id, true)}>Sign me up</ActionButton>
            )}
            <p className="text-sm text-silver-300">Sign up until you tee off. Play 18 at {g.courseName} that day in the app, with anyone; your round counts.</p>
          </div>
        )}
        {r.lines.length > 0 && (
          <table className="w-full text-left" aria-label="Results">
            <thead className="text-xs uppercase text-silver-400">
              <tr><th className="py-1 font-semibold">Pos</th><th className="py-1 font-semibold">Player</th><th className="py-1 text-right font-semibold">Thru</th><th className="py-1 text-right font-semibold">{g.counts === 'net' ? 'Net' : 'Score'}</th><th className="py-1 text-right font-semibold">Skins</th><th className="py-1 text-right font-semibold">Won</th></tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {r.lines.map((l) => (
                <tr key={l.id} className={l.id === player.id ? 'text-gold-400' : ''}>
                  <td className="py-2">{l.position ? `${l.tied ? 'T' : ''}${l.position}` : '—'}</td>
                  <td className="max-w-[9rem] truncate py-2 font-semibold">{l.name}</td>
                  <td className="py-2 text-right">{l.thru === 0 ? '—' : l.thru === 18 ? 'F' : l.thru}</td>
                  <td className="py-2 text-right">{l.thru ? toParText(l.toPar) : ''}</td>
                  <td className="py-2 text-right">{l.skins || ''}</td>
                  <td className="py-2 text-right font-semibold">{l.cents ? money(l.cents) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {skinsWon.length > 0 && (
          <p className="text-sm text-silver-300" data-testid="weekly-skins">
            Skins{r.skinValue ? ` (${money(r.skinValue)} each)` : ''}: {[...new Set(skinsWon.map((s) => s.winner!))].map((id) => `${nameOf.get(id)} ${skinsWon.filter((s) => s.winner === id).map((s) => s.hole).join(', ')}`).join(' · ')}
          </p>
        )}
        {live && r.lines.length > 0 && <p className="text-xs text-silver-400">Money so far; it settles when everyone finishes.</p>}
      </section>

      {money_.length > 0 && (
        <section aria-labelledby="money" className="space-y-2">
          <h2 id="money" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">{today.slice(0, 4)} money list</h2>
          <ul className="divide-y divide-white/10" aria-label="Money list">
            {money_.map((m, i) => (
              <li key={m.id} className="flex min-h-[52px] items-center gap-3">
                <span className="w-6 text-silver-400">{i + 1}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.name}</span><span className="block text-xs text-silver-400">{m.played} {m.played === 1 ? 'week' : 'weeks'} · won {money(m.won)}</span></span>
                <span className={`text-lg font-bold ${m.net > 0 ? 'text-gold-400' : m.net < 0 ? 'text-silver-300' : ''}`}>{signed(m.net)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-silver-400">After buy-ins. Cash changes hands at the club.</p>
        </section>
      )}

      {past.length > 0 && (
        <section aria-labelledby="past" className="space-y-2">
          <h2 id="past" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Past weeks</h2>
          <ul className="divide-y divide-white/10">
            {past.map((x) => {
              const top = x.result.lines.filter((l) => l.cents > 0).sort((a, b) => b.cents - a.cents)[0];
              return (
                <li key={x.date}>
                  <Link href={`/clubs/${id}/weekly/${g.id}?date=${x.date}`} className="flex min-h-[52px] items-center justify-between gap-2">
                    <span className="font-semibold">{dayText(x.date)}</span>
                    <span className="truncate text-sm text-silver-300">{x.signups.length} in · {money(x.result.pot)}{top ? ` · ${top.name} ${money(top.cents)}` : ''}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-3">
          <Link href={`/clubs/${id}/weekly/${g.id}/edit`} className="inline-flex min-h-[48px] items-center rounded-lg border-2 border-white/30 px-4 font-semibold">Change the game</Link>
          <ActionButton action={stopWeeklyGame.bind(null, g.id)} kind="plain" confirm={`Stop ${g.name}? Past weeks and the money list stay.`}>Stop the game</ActionButton>
        </div>
      )}
    </div>
  );
}

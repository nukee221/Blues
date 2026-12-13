import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getPodsView } from '@/actions/pods';
import { formatPodPoints } from '@/lib/pods';
import PodStartCard from '@/components/PodStartCard';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

/** Players' view of the pods: standings (win 1, halve ½) and every round-robin match. */
export default async function PodsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireTourPlayer();
  const { id } = await params;
  const result = await getPodsView(id);
  if (!result.ok) notFound();
  const v = result.data;
  const name = (pid: string) => v.names[pid] ?? 'Player';
  return (
    <div className="space-y-6">
      <div>
        <Link href={`/events/${id}`} className="eyebrow inline-flex min-h-[44px] items-center text-silver-300">
          ← {v.eventName}
        </Link>
        <h1 className="display text-5xl">
          {t("The")} <span className="text-gold-grad">{t("pods")}</span>
        </h1>
        <p className="mt-2 text-sm text-silver-300">
          Win 1 · halve ½{v.advance ? ` · top ${v.advance} go to the knockout` : ''}. Two tied players are split by their head-to-head match; other ties are decided by the commissioners.
        </p>
      </div>
      {v.pods.length === 0 && <p className="card-dark p-4 text-silver-300">{t("The pods are not drawn yet.")}</p>}
      {v.knockoutDrawn && (
        <Link href={`/events/${id}/bracket`} className="btn-red w-full">
          {t("Knockout bracket")}
        </Link>
      )}
      {v.pods.map((p) => (
        <section key={p.id} aria-label={p.name} className="space-y-3">
          <h2 className="display border-b-2 border-gold-400/70 pb-2 text-3xl">{p.name}</h2>
          <div className="-mx-5 border-y border-white/10">
            <table className="w-full border-collapse text-base">
              <thead>
                <tr className="bg-navy-950 text-left font-label text-xs font-semibold uppercase tracking-wider text-silver-300">
                  <th className="px-2 py-2">{t("Pos")}</th>
                  <th className="px-2 py-2">{t("Player")}</th>
                  <th className="px-1.5 py-2 text-right">W-H-L</th>
                  <th className="px-2 py-2 text-right">{t("Pts")}</th>
                </tr>
              </thead>
              <tbody>
                {p.standings.map((r, i) => (
                  <tr key={r.playerId} className={`border-b border-white/10 ${r.playerId === v.me ? 'bg-navy-600' : i % 2 ? 'bg-navy-900' : 'bg-navy-800'}`}>
                    <td className="display px-2 py-3 text-2xl">
                      <span className={r.position === 1 && !r.needsDecision ? 'text-gold-grad' : 'text-silver-300'}>{r.needsDecision ? `T${r.position}` : r.position}</span>
                    </td>
                    <td className="w-full px-2 py-2 font-semibold text-white">{name(r.playerId)}</td>
                    <td className="px-1.5 py-3 text-right tabular-nums text-silver-300">{r.won}-{r.halved}-{r.lost}</td>
                    <td className="px-2 py-3 text-right text-lg font-bold tabular-nums text-white">{formatPodPoints(r.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2">
            {p.matches.map((m) => {
              const mine = m.a === v.me || m.b === v.me;
              const line = (pid: string) => (
                <span className={m.winner === pid ? 'font-bold text-white' : 'text-silver-300'}>{name(pid)}</span>
              );
              return (
                <li key={m.id} aria-label={`${name(m.a)} v ${name(m.b)}`} className={`row-card space-y-2 px-3 py-2 ${mine ? 'ring-2 ring-gold-400' : ''}`}>
                  <div className="flex min-h-[32px] items-center justify-between gap-2">
                    <span className="min-w-0">
                      {line(m.a)} <span className="text-silver-400">v</span> {line(m.b)}
                    </span>
                    <span data-testid="pod-match-status" className={`shrink-0 font-label text-sm font-semibold uppercase tracking-wider ${m.live ? 'text-white' : 'text-gold-400'}`}>
                      {m.halved ? `Halved${m.score ? ` ${m.score}` : ''}` : m.winner ? (m.score ?? 'Won') : m.live ?? (m.hasCard ? t("Card started") : t("To play"))}
                    </span>
                  </div>
                  {m.code && !m.winner && !m.halved && (
                    <p className="text-sm text-silver-300">
                      {t("Card code")} <strong className="tracking-widest text-white">{m.code}</strong> ·{' '}
                      <a className="inline-flex min-h-[44px] items-center font-semibold text-gold-400 underline" href={`/c/${m.code}`}>{t("Open scorecard")}</a>
                    </p>
                  )}
                  {mine && !m.hasCard && !m.winner && !m.halved && !v.knockoutDrawn && v.eventStatus === 'in_progress' && (
                    <PodStartCard eventId={v.eventId} matchId={m.id} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

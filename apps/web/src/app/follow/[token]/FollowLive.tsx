'use client';
import { useEffect, useState } from 'react';
import { followedRound } from '@/actions/roundLink';
import { useT } from '@/components/LangProvider';
import { ACT } from '@/lib/actionCodes';
import { toParText } from '@/lib/casualRound';
import { everyOnScreen } from '@/lib/poll';
import type { FollowedRound } from '@/lib/roundFollow';
import { formatRoundDate } from '@/lib/time';

/** The round's scores, asked again every 30 seconds while on screen; `null` once the link stops. */
export default function FollowLive({ token, initial }: { token: string; initial: FollowedRound | null }) {
  const t = useT();
  const [round, setRound] = useState(initial);
  const [stale, setStale] = useState(false);
  const live = !!round;
  useEffect(() => {
    if (!live) return;
    return everyOnScreen(() => {
      followedRound(token).then((r) => {
        if (r.ok) setRound(r.data);
        else if (r.code === ACT.notFound) setRound(null);
        setStale(!r.ok && r.code !== ACT.notFound);
      }).catch(() => setStale(true));
    }, 30_000);
  }, [token, live]);

  if (!round) {
    return (
      <div className="space-y-2" data-testid="follow-ended">
        <h1 className="display text-3xl">{t('This link has ended')}</h1>
        <p className="text-silver-300">{t('A link works on the day of the round, until someone in the group stops it. Ask them for a new one.')}</p>
      </div>
    );
  }
  const nines = [round.holes.slice(0, 9), round.holes.slice(9)].filter((x) => x.length);
  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow text-gold-400">{t('Live round')} · {formatRoundDate(round.date)}</p>
        <h1 className="display text-3xl">{round.course}</h1>
        <p className="mt-1 text-xl font-bold" data-testid="follow-now">{round.finished ? t('Final scores') : round.hole === null ? t('Finishing up') : t('On hole {n}', { n: round.hole })}</p>
        <p role="status" className="text-sm text-silver-300">{stale ? t('No connection. These are the last scores we got.') : t('Scores update by themselves.')}</p>
      </div>
      <ul className="space-y-2">
        {round.lines.map((l, i) => (
          <li key={i} data-testid="follow-line" className="row-card flex items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <p className="break-words text-xl font-bold">{l.name}</p>
              <p className="text-sm font-semibold text-silver-300">{l.thru ? `${l.gross} ${t('thru')} ${l.thru}` : t('No scores yet')}</p>
              {l.leftAfter !== null && <p className="text-sm font-semibold text-gold-400">{t('Left after hole {n}', { n: l.leftAfter })}</p>}
            </div>
            {l.thru > 0 && <p className="display shrink-0 text-4xl">{toParText(l.toPar)}</p>}
          </li>
        ))}
      </ul>
      {nines.map((nine, k) => (
        <table key={k} className="w-full table-fixed border-collapse text-center text-sm">
          <caption className="sr-only">{t('Holes {a} to {b}', { a: nine[0]!.number, b: nine[nine.length - 1]!.number })}</caption>
          <thead>
            <tr className="border-b-2 border-gold-400 font-bold">
              <th scope="col" className="w-[26%] py-1 text-left">{t('Hole')}</th>
              {nine.map((h) => <th key={h.number} scope="col">{h.number}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-white/20 text-silver-300">
              <th scope="row" className="py-1 text-left font-semibold">{t('Par')}</th>
              {nine.map((h) => <td key={h.number}>{h.par}</td>)}
            </tr>
            {round.lines.map((l, i) => (
              <tr key={i} className="border-b border-white/20">
                <th scope="row" className="break-words py-1 pr-1 text-left font-semibold">{l.name}</th>
                {nine.map((h, j) => <td key={h.number} className="text-base font-bold">{l.scores[k * 9 + j] ?? '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

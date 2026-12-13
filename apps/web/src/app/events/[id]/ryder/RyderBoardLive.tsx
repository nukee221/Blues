'use client';
import { useEffect, useState, useTransition } from 'react';
import { getRyderBoardView, setPlayoffWinner, type RyderBoardView } from '@/actions/ryderBoard';
import { useT } from '@/components/LangProvider';
import { everyOnScreen } from '@/lib/poll';

const POLL_MS = 20_000;
const fmt = (n: number) => {
  const w = Math.floor(n);
  return n - w >= 0.5 ? (w ? `${w}½` : '½') : String(w);
};
const TITLE = { bestBall: 'Best ball 1–6', altShot: 'Alt shot 7–12', singles1: 'Singles 13–18', singles2: 'Singles 13–18' } as const;

/** Red v Blue: the live total and every tee time's four matches. */
export default function RyderBoardLive({ initial }: { initial: RyderBoardView }) {
  const tr = useT();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  async function refresh() {
    const r = await getRyderBoardView(v.eventId);
    if (r.ok) setV(r.data);
  }
  useEffect(() => {
    const stop = everyOnScreen(() => void refresh(), POLL_MS);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.eventId]);
  const short = (id: string) => (v.names[id] ?? 'Player').split(' ').slice(-1)[0];
  const tone = (w: string | null, up: number) => (w === 'red' || (!w && up > 0) ? 'text-red-400' : w === 'blue' || (!w && up < 0) ? 'text-sky-300' : 'text-white');

  return (
    <div className="space-y-4">
      <section aria-label={tr("Total")} className="card-dark p-4 text-center">
        <p className="display text-5xl">
          <span className="text-red-400">{fmt(v.red)}</span> <span className="text-silver-400">–</span> <span className="text-sky-300">{fmt(v.blue)}</span>
        </p>
        <p className="mt-1 font-label text-sm font-semibold uppercase tracking-wider text-silver-300">
          <span className="text-red-400">{tr("Red")}</span> v <span className="text-sky-300">{tr("Blue")}</span> · {v.teeTimes.length * 4} points
        </p>
        {v.winner && (
          <p role="status" className="ribbon mt-3">{v.winner === 'red' ? 'Red' : 'Blue'} wins the cup{v.tied ? tr(" (chipping playoff)") : ''}</p>
        )}
        {v.tied && !v.winner && <p role="status" className="mt-3 font-semibold text-gold-400">{tr("Tied: chipping playoff")}</p>}
      </section>

      {v.tied && v.isCommissioner && v.eventStatus !== 'final' && (
        <div className="card-dark space-y-2 p-3">
          <p className="text-sm text-silver-300">{tr("Record the chipping playoff winner (decides the cup and the winners’ bonus).")}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['red', 'blue'] as const).map((t) => (
              <button key={t} type="button" disabled={pending} className={`${t === 'red' ? 'bg-brandred-600' : 'bg-sky-700'} min-h-[48px] rounded-lg font-label font-semibold uppercase tracking-wider text-white disabled:opacity-50 ${v.playoffWinner === t ? 'ring-2 ring-gold-400' : ''}`}
                onClick={() => {
                  setError(null);
                  start(async () => {
                    const r = await setPlayoffWinner(v.eventId, t);
                    if (!r.ok) setError(r.error);
                    await refresh();
                  });
                }}>
                {t === 'red' ? 'Red' : 'Blue'} won the playoff
              </button>
            ))}
          </div>
          {error && <p role="alert" className="text-brandred-500">{error}</p>}
        </div>
      )}

      {v.teeTimes.length === 0 && <p className="card-dark p-4 text-silver-300">{tr("Tee times appear once the lineups are set and the groups are made.")}</p>}
      {v.teeTimes.map((t) => (
        <section key={t.slot} aria-label={`Tee time ${t.slot}`} className="row-card p-3">
          <div className="flex items-baseline justify-between">
            <h2 className="eyebrow text-gold-400">Tee time {t.slot}</h2>
            {t.signed && <span className="text-xs font-semibold text-gold-400">{tr("Signed ✓")}</span>}
          </div>
          <p className="text-sm">
            <span className="font-semibold text-red-400">{t.lineup.red.map(short).join(' & ')}</span>
            <span className="text-silver-400"> v </span>
            <span className="font-semibold text-sky-300">{t.lineup.blue.map(short).join(' & ')}</span>
          </p>
          <ul className="mt-1 space-y-0.5">
            {t.segments.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-silver-300">
                  {tr(TITLE[s.key])}
                  {s.key.startsWith('singles') && (
                    <span className="text-silver-400"> · {short(t.lineup.singles[s.key === 'singles1' ? 0 : 1][0])} v {short(t.lineup.singles[s.key === 'singles1' ? 0 : 1][1])}</span>
                  )}
                </span>
                <span className={`shrink-0 font-label font-semibold uppercase tracking-wider ${tone(s.winner, s.up)}`}>{s.label}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="text-xs text-silver-400">{tr("Updates every 20 seconds.")}</p>
    </div>
  );
}

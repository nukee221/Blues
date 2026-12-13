'use client';
import { useEffect, useState, useTransition } from 'react';
import { getDraftView, makePick, startDraft, undoLastPick, type DraftView } from '@/actions/ryderDraft';
import { formatHandicap } from '@/lib/handicapFormat';
import { useT } from '@/components/LangProvider';
import { everyOnScreen } from '@/lib/poll';

const POLL_MS = 5000;
const TEAM = {
  red: { label: 'Red', bar: 'border-brandred-500', text: 'text-red-400', bg: 'bg-brandred-600' },
  blue: { label: 'Blue', bar: 'border-sky-400', text: 'text-sky-300', bg: 'bg-sky-700' },
} as const;

/** The live draft board: both teams, who is on the clock, and the players left (Pick for the captain on the clock). */
export default function DraftRoom({ initial }: { initial: DraftView }) {
  const t = useT();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const r = await getDraftView(v.eventId);
    if (r.ok) setV(r.data);
  }
  useEffect(() => {
    const stop = everyOnScreen(() => void refresh(), POLL_MS);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.eventId]);

  function act(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? t("Something went wrong"));
        await refresh();
      } catch {
        setError(t("Could not reach the server. Try again."));
      }
    });
  }

  const name = (id: string) => v.names[id] ?? 'Player';
  const onClockCaptain = v.onClock ? v.captains[v.onClock] : null;
  const canPick = !!v.onClock && (v.me === onClockCaptain || v.isCommissioner);
  const teamList = (t: 'red' | 'blue') => (
    <section aria-label={`${TEAM[t].label} team`} className={`row-card border-l-4 ${TEAM[t].bar} p-3`}>
      <h2 className={`display text-2xl ${TEAM[t].text}`}>
        {TEAM[t].label} <span className="text-base text-silver-300">({v[t].length})</span>
      </h2>
      <ol className="mt-1 space-y-1">
        {v[t].map((id, i) => (
          <li key={id} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0">
              <span className="block truncate font-semibold text-white">{name(id)}</span>
              <span className="block text-xs text-silver-400">Index {formatHandicap(v.index[id])}</span>
            </span>
            <span className="shrink-0 text-xs text-silver-400">{i === 0 ? 'Captain' : `#${v.pickNoOf[id]}`}</span>
          </li>
        ))}
      </ol>
    </section>
  );

  return (
    <div className="space-y-4">
      {!v.started ? (
        <div className="card-dark space-y-2 p-4">
          <p className="text-silver-300">
            {v.fieldSize} registered · {TEAM[v.firstPick].label} picks first. The draft starts once registration is closed.
          </p>
          {v.isCommissioner && (
            <button type="button" disabled={pending} onClick={() => act(() => startDraft(v.eventId))} className="btn-gold w-full disabled:opacity-50">
              {t("Start draft")}
            </button>
          )}
        </div>
      ) : v.done ? (
        <div className="space-y-2">
          <p role="status" className="ribbon text-center">{t("Draft complete")}</p>
          <a href={`/events/${v.eventId}/lineups`} className="btn-gold w-full">{t("Go to the lineups")}</a>
        </div>
      ) : (
        <p role="status" className={`rounded-lg px-3 py-3 text-center font-label text-lg font-semibold uppercase tracking-wider text-white ${TEAM[v.onClock!].bg}`}>
          Pick {v.nextPick}: {TEAM[v.onClock!].label} ({name(onClockCaptain ?? '')}) is on the clock
          {v.me === onClockCaptain ? t(" · your pick") : ''}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        {teamList('red')}
        {teamList('blue')}
      </div>

      {v.started && !v.done && (
        <section aria-label={t("Available players")} className="space-y-2">
          <h2 className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Available ({v.available.length})</h2>
          <ul className="divide-y divide-white/10">
            {[...v.available]
              .sort((a, b) => (v.index[a] ?? 99) - (v.index[b] ?? 99))
              .map((id) => (
                <li key={id} className="flex min-h-[52px] items-center justify-between gap-2 py-1">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-white">{name(id)}</span>
                    <span className="block text-xs text-silver-400">Index {formatHandicap(v.index[id])}</span>
                  </span>
                  {canPick && (
                    <button type="button" disabled={pending} onClick={() => act(() => makePick(v.eventId, id))} className="btn-red min-w-[88px] disabled:opacity-50">
                      {t("Pick")}
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}

      {v.isCommissioner && v.started && Object.keys(v.pickNoOf).length > 0 && (
        <button type="button" disabled={pending} onClick={() => { if (window.confirm(t("Undo the last pick?"))) act(() => undoLastPick(v.eventId)); }} className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border-2 border-white/25 font-label font-semibold uppercase tracking-wider text-silver-300">
          {t("Undo last pick")}
        </button>
      )}
      {error && <p role="alert" className="font-semibold text-brandred-500">{error}</p>}
      <p className="text-xs text-silver-400">{t("Updates every 5 seconds.")}</p>
    </div>
  );
}

'use client';
import { useEffect, useState, useTransition } from 'react';
import { getLineupView, makeRyderGroups, submitLineup, undoLineup, type LineupView } from '@/actions/ryderLineups';
import { formatHandicap } from '@/lib/handicapFormat';
import { useT } from '@/components/LangProvider';
import { everyOnScreen } from '@/lib/poll';

const POLL_MS = 5000;
const LABEL = { red: 'Red', blue: 'Blue' } as const;
const TEXT = { red: 'text-red-400', blue: 'text-sky-300' } as const;
const BG = { red: 'bg-brandred-600', blue: 'bg-sky-700' } as const;
const field = 'mt-1 block min-h-[44px] w-full rounded-lg border-2 border-white/20 bg-navy-900 px-2 font-sans text-base normal-case tracking-normal text-white focus:border-gold-400 focus:outline-none';

/** Tee time by tee time: the first-pick team sends a pair, the other team answers with its pair and the singles. */
export default function LineupRoom({ initial }: { initial: LineupView }) {
  const t = useT();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');

  async function refresh() {
    const r = await getLineupView(v.eventId);
    if (r.ok) setV(r.data);
  }
  useEffect(() => {
    const stop = everyOnScreen(() => void refresh(), POLL_MS);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.eventId]);

  function act(label: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? t("Something went wrong"));
        else {
          setNotice(label);
          setA('');
          setB('');
        }
        await refresh();
      } catch {
        setError(t("Could not reach the server. Try again."));
      }
    });
  }

  const name = (id: string | null) => (id ? v.names[id] ?? 'Player' : '—');
  /** "Alex Turner (8.4)": name with handicap index. */
  const withIdx = (id: string | null) => (id ? `${name(id)} (${formatHandicap(v.index[id])})` : '—');
  if (!v.draftDone || !v.state) {
    return <p className="card-dark p-4 text-silver-300">{t("Lineups open once the draft is complete.")}</p>;
  }
  const s = v.state;
  const team = s.turn === 'first' ? v.first : s.turn === 'second' ? v.second : null;
  const mine = team !== null && (v.me === v.captains[team] || v.isCommissioner);
  const left = s.turn === 'first' ? s.firstLeft : s.secondLeft;
  const current = v.slots.find((x) => x.slot === s.slot);

  return (
    <div className="space-y-4">
      <p className="text-sm text-silver-300">
        {LABEL[v.first]} (first pick) sends out each pair first; {LABEL[v.second]} answers with its pair and the singles matchups for holes 13–18.
      </p>

      {v.slots.filter((x) => x.firstA).map((x) => (
        <section key={x.slot} aria-label={`Tee time ${x.slot}`} className="row-card p-3">
          <h2 className="eyebrow text-gold-400">Tee time {x.slot}</h2>
          <div className="mt-1 grid grid-cols-2 gap-2 text-sm">
            <div>
              <p className={`font-label font-semibold uppercase ${TEXT[v.first]}`}>{LABEL[v.first]}</p>
              <p className="font-semibold text-white">{withIdx(x.firstA)}</p>
              <p className="font-semibold text-white">{withIdx(x.firstB)}</p>
            </div>
            <div>
              <p className={`font-label font-semibold uppercase ${TEXT[v.second]}`}>{LABEL[v.second]}</p>
              <p className="font-semibold text-white">{x.secondA ? withIdx(x.secondA) : t("To answer")}</p>
              <p className="font-semibold text-white">{x.secondB ? withIdx(x.secondB) : ''}</p>
            </div>
          </div>
          {x.secondA && (
            <p className="mt-2 text-xs text-silver-300">
              Singles 13–18: {name(x.firstA)} v {name(x.secondA)} · {name(x.firstB)} v {name(x.secondB)}
            </p>
          )}
        </section>
      ))}

      {s.done ? (
        <div className="space-y-2">
          <p role="status" className="ribbon text-center">{t("Every tee time is set")}</p>
          {v.isCommissioner && !v.grouped && (
            <button type="button" disabled={pending} onClick={() => act('Groups made: set tee times on the round page', () => makeRyderGroups(v.eventId))} className="btn-gold w-full disabled:opacity-50">
              {t("Make the groups")}
            </button>
          )}
          {v.grouped && <p className="text-center text-sm text-silver-300">{t("Groups are made. The commissioner sets tee times and sends the tee sheet.")}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <p role="status" className={`rounded-lg px-3 py-3 text-center font-label text-lg font-semibold uppercase tracking-wider text-white ${BG[team!]}`}>
            Tee time {s.slot}: {LABEL[team!]} {s.turn === 'first' ? t("sends a pair") : 'answers'}
            {v.me === v.captains[team!] ? t(" · your turn") : ''}
          </p>
          {mine && (
            <form
              className="card-dark space-y-2 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                act(`Tee time ${s.slot} sent`, () => submitLineup(v.eventId, a, b));
              }}
            >
              <label className="eyebrow block text-silver-300">
                {s.turn === 'first' ? t("Player 1") : `Plays ${withIdx(current?.firstA ?? null)} in the singles`}
                <select aria-label={s.turn === 'first' ? t("Player 1") : t("Singles v first player")} className={field} value={a} onChange={(e) => setA(e.target.value)}>
                  <option value="">Choose…</option>
                  {left.filter((p) => p !== b).map((p) => <option key={p} value={p}>{withIdx(p)}</option>)}
                </select>
              </label>
              <label className="eyebrow block text-silver-300">
                {s.turn === 'first' ? t("Player 2") : `Plays ${withIdx(current?.firstB ?? null)} in the singles`}
                <select aria-label={s.turn === 'first' ? t("Player 2") : t("Singles v second player")} className={field} value={b} onChange={(e) => setB(e.target.value)}>
                  <option value="">Choose…</option>
                  {left.filter((p) => p !== a).map((p) => <option key={p} value={p}>{withIdx(p)}</option>)}
                </select>
              </label>
              <button type="submit" disabled={pending || !a || !b} className="btn-red w-full disabled:opacity-50">
                {s.turn === 'first' ? t("Send this pair") : t("Send the answer")}
              </button>
              <p className="text-xs text-silver-400">{t("The other team sees it once you send it.")}</p>
            </form>
          )}
        </div>
      )}

      {v.isCommissioner && !v.grouped && v.slots.some((x) => x.firstA) && (
        <button type="button" disabled={pending} onClick={() => { if (window.confirm(t("Undo the last lineup step?"))) act('Undone', () => undoLineup(v.eventId)); }} className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border-2 border-white/25 font-label font-semibold uppercase tracking-wider text-silver-300">
          {t("Undo last step")}
        </button>
      )}
      {error && <p role="alert" className="font-semibold text-brandred-500">{error}</p>}
      {notice && <p className="text-sm text-gold-400">{notice}</p>}
    </div>
  );
}

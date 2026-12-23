'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { endRoundHere, finishRound } from '@/actions/rounds';
import { createScoreQueue, type QueueState, type ScoreEntry, type ScoreQueue } from '@/lib/scoreQueue';
import { phoneClockBase, sendEverydayScores } from '@/lib/everydaySave';
import { pageStorage } from '@/lib/pageStorage';
import { useT } from '@/components/LangProvider';
import { QueueWarnings } from '@/components/QueueWarnings';
import { toParText } from '@/lib/casualRound';
import EndRound from '@/components/EndRound';
import { leftEarlyError } from '@/lib/leftEarlyText';
import { byPlayer, pastLeft, roundCompletion, scrambleComplete } from '@/lib/roundCompletion';
import { formatRoundDate } from '@/lib/time';
import { EMPTY_STATS } from '@/lib/golfStats';
import type { CasualRoundView } from '@/lib/casualRoundServer';

const cell = 'h-11 w-11 rounded-md border-2 border-white/20 bg-navy-800/80 text-center text-lg font-bold text-white focus:border-gold-400 focus:outline-none disabled:opacity-40';
const first = (name: string) => name.split(' ')[0]!.slice(0, 7);

/** Every hole for every player at once, plus my putts if I want them. Save sends only the boxes typed here (HQ #38); Finish locks the card. */
export default function WholeCard({ view }: { view: CasualRoundView }) {
  const router = useRouter();
  const tr = useT();
  const queue = useRef<ScoreQueue | null>(null);
  const [qs, setQs] = useState<QueueState | null>(null);
  type Base = { scores: Record<string, string[]>; putts: string[] };
  /** The server's copy of the card. */
  const fromServer = useCallback((): Base => ({
    scores: Object.fromEntries(view.players.map((p) => [p.id, view.holes.map((_, i) => String(view.scores[p.id]?.[i] ?? ''))])),
    putts: view.holes.map((_, i) => String(view.myStats[i]?.putts ?? '')),
  }), [view]);
  /** `b` with this phone's unsent changes on top. A change that was sent stays shown. */
  const withQueue = useCallback((b: Base): Base => {
    const scores = Object.fromEntries(Object.entries(b.scores).map(([k, v]) => [k, [...v]]));
    const mine = [...b.putts];
    const at = (hole: number) => view.holes.findIndex((h) => h.number === hole);
    for (const e of queue.current?.entries() ?? []) {
      const i = at(e.hole);
      if (i < 0 || !scores[e.playerId]) continue;
      if (!e.statsOnly) scores[e.playerId]![i] = String(e.gross);
      if (e.playerId === view.myRow && e.stats && (!e.fields || e.fields.includes('putts'))) mine[i] = String(e.stats.putts ?? '');
    }
    return { scores, putts: mine };
  }, [view]);
  const [base, setBase] = useState(fromServer);
  /**
   * HQ #38: only what was typed here, each box with the time it was typed. Save sends these and nothing else, so a card
   * opened before another phone's correction can't put its old copy back; a retry keeps the same times.
   */
  type Typed = { value: string; at: string; clockBase: number };
  const [scoreEdits, setScoreEdits] = useState<Record<string, Typed>>({});
  const [puttEdits, setPuttEdits] = useState<Record<number, Typed>>({});
  const grid: Record<string, string[]> = Object.fromEntries(view.players.map((p) => [p.id, view.holes.map((_, i) => scoreEdits[`${p.id}:${i}`]?.value ?? base.scores[p.id]?.[i] ?? '')]));
  const putts = view.holes.map((_, i) => puttEdits[i]?.value ?? base.putts[i] ?? '');
  const typedNow = useRef({ scoreEdits, puttEdits });
  typedNow.current = { scoreEdits, puttEdits };
  const [withPutts, setWithPutts] = useState(view.myStats.some((s) => s?.putts != null));
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  // The same queue as the hole-by-hole card: a change that can't be sent stays on this phone and goes when there is signal.
  useEffect(() => {
    if (view.finished) return;
    let live = true;
    const q = createScoreQueue(pageStorage(), (entries, keep) => sendEverydayScores(view.id, entries, keep), { code: `round_${view.id}`, clockBase: phoneClockBase, onChange: (st) => { if (live) setQs(st); } });
    queue.current = q;
    const flush = () => void q.flush().catch(() => {});
    flush();
    const t = window.setInterval(flush, 15000);
    window.addEventListener('online', flush);
    return () => { live = false; setQs(null); window.clearInterval(t); window.removeEventListener('online', flush); queue.current = null; };
  }, [view.id, view.finished]);
  useEffect(() => { setBase(fromServer()); }, [fromServer]);
  useEffect(() => { setBase(withQueue); }, [withQueue, qs?.pending]);
  // Just refused: show the score that beat mine (the refresh below brings the rest).
  const refusals = (queue.current?.failed() ?? []).filter((f) => f.reason === 'stale').map((f) => `${f.entry.playerId}:${f.entry.hole}:${f.current?.at}`).join();
  useEffect(() => {
    if (!refusals) return;
    const beat = (queue.current?.failed() ?? []).filter((f) => f.reason === 'stale' && f.current);
    setBase((b) => ({ ...b, scores: Object.fromEntries(Object.entries(b.scores).map(([pid, xs]) => [pid, xs.map((v, i) => String(beat.find((f) => f.entry.playerId === pid && f.entry.hole === view.holes[i]!.number)?.current!.gross ?? v))])) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a refusal arrives
  }, [refusals]);
  // Something reached the server, or was refused: get its copy (there was signal a moment ago).
  const answered = (qs?.synced ?? 0) + (qs?.dropped ?? 0);
  useEffect(() => { if (answered) router.refresh(); }, [answered, router]);
  const num = (v: string | undefined) => (v && /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 20 ? Number(v) : null);
  /** A hole after someone left early: blank, and not for typing (HQ #34). */
  const gone = (p: { leftAfter: number | null }, i: number) => pastLeft(view.order, p.leftAfter, view.holes[i]!.number);
  // The same rule as the server's Finish.
  const state = roundCompletion({
    holes: view.holes.map((h) => h.number), order: view.order, players: view.players, scores: Object.fromEntries(view.players.map((p) => [p.id, grid[p.id]!.map(num)])),
    scrambleDone: !!view.scramble && scrambleComplete(view.scramble.settings.teams.length, view.holes.length, view.scramble.scores),
  });
  const total = (p: { id: string; leftAfter: number | null }) => {
    const xs = grid[p.id]!.map((v, i) => (gone(p, i) ? null : num(v)));
    const done = xs.map((g, i) => (g === null ? null : g - view.holes[i]!.par)).filter((x): x is number => x !== null);
    return { gross: xs.reduce<number>((t, g) => t + (g ?? 0), 0), toPar: done.reduce((t, x) => t + x, 0), thru: done.length };
  };
  /** The typed boxes as queue entries. Putts on a hole with no score wait for the score. */
  const typed = () => view.players.flatMap((p) => view.holes.flatMap((h, i): ScoreEntry[] => {
    const s = scoreEdits[`${p.id}:${i}`];
    const pt = p.id === view.myRow && withPutts ? puttEdits[i] : undefined;
    const gross = num(grid[p.id]![i]);
    if (gross === null || (!s && !pt)) return [];
    const stats = pt && { stats: { ...(view.myStats[i] ?? EMPTY_STATS), putts: pt.value === '' ? null : Number(pt.value) }, fields: ['putts' as const] };
    if (!s) return [{ playerId: p.id, hole: h.number, gross, clientTs: pt!.at, clockBase: pt!.clockBase, ...stats, statsOnly: true }];
    return [{ playerId: p.id, hole: h.number, gross, clientTs: s.at, clockBase: Math.max(s.clockBase, pt?.clockBase ?? 0), ...stats, ...(pt && pt.at > s.at ? { statsTs: pt.at } : {}) }];
  }));
  // Not a transition: that would hold back what is typed or saved here until the whole save is over.
  const save = async (finish: false | 'full' | 'partial') => {
    setPending(true);
    try { await saveNow(finish); } catch { setMsg(tr('Something went wrong. Check the card, then try again.')); } finally { setPending(false); }
  };
  const saveNow = async (finish: false | 'full' | 'partial') => {
    const q = queue.current;
    if (!q) return;
    setMsg(null);
    const entries = typed();
    const sentScores = scoreEdits;
    const sentPutts = withPutts ? puttEdits : {};
    for (const e of entries) q.enqueue(e);
    // In the queue now (kept on the phone). A box changed again meanwhile stays typed.
    const inQueue = (pid: string, i: number) => entries.some((e) => e.playerId === pid && e.hole === view.holes[i]?.number);
    setBase(withQueue);
    setScoreEdits((m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => { const [pid, i] = k.split(':'); return v !== sentScores[k] || !inQueue(pid!, Number(i)); })));
    setPuttEdits((m) => Object.fromEntries(Object.entries(m).filter(([i, v]) => v !== sentPutts[Number(i)] || !inQueue(view.myRow ?? '', Number(i)))));
    try {
      while (q.pending()) await q.flush();
      if (q.unread()) return;
    } catch (e) {
      // No signal: the queue line says so. A reason from the server (the round is finished, say) is shown.
      if ((e as { code?: unknown } | null)?.code) setMsg(tr((e as Error).message));
      else if (finish) setMsg(tr('Not finished: some scores have not been sent yet. They are saved on this phone.'));
      return;
    }
    if (q.dropped()) return finish ? setMsg(tr('Not finished: check the scores listed above first.')) : undefined;
    const left = Object.entries(typedNow.current.scoreEdits).filter(([, v]) => num(v.value) !== null).length;
    const lonePutts = withPutts && Object.keys(typedNow.current.puttEdits).length > 0;
    if (finish) {
      if (left || lonePutts) return setMsg(tr('A box changed while saving, so the round was not finished. Check it, then tap Save and finish again.'));
      const f = await (finish === 'partial' ? endRoundHere(view.id) : finishRound(view.id, true));
      if (!f.ok) { setMsg(leftEarlyError(tr, f)); router.refresh(); return; } // another phone may have changed something
      router.push(`/rounds/${view.id}`);
      return;
    }
    if (lonePutts && !left) return setMsg(tr('Putts on a hole with no score are not saved yet. Add the score too.'));
    setSaved(!left);
  };
  const stamp = () => new Date().toISOString();
  /** Typed back to what was there: not a change. */
  const put = <K extends string | number>(m: Record<K, Typed>, k: K, value: string, was: string) => {
    const next = { ...m };
    if (value === was) delete next[k]; else next[k] = { value, at: stamp(), clockBase: phoneClockBase() };
    return next;
  };
  const set = (pid: string, i: number, v: string) => { setSaved(false); setScoreEdits((m) => put(m, `${pid}:${i}`, v.replace(/\D/g, '').slice(0, 2), base.scores[pid]?.[i] ?? '')); };
  const setPutt = (i: number, v: string) => { setSaved(false); setPuttEdits((m) => put(m, i, v.replace(/\D/g, '').slice(0, 1), base.putts[i] ?? '')); };
  const unsent = qs?.pending ?? 0;
  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow text-gold-400">Whole card · {formatRoundDate(view.playDate)}{view.practice ? ' · practice' : ''}</p>
        <h1 className="display text-3xl">{view.courseName}</h1>
        <p className="text-silver-300">{view.teeName} tees · {view.holes.length} holes</p>
      </div>
      {view.finished ? (
        <p className="card-dark p-4 text-silver-300">This round is finished. Reopen it on the hole-by-hole card to change a score.</p>
      ) : (
        <>
          {view.myRow && (
            <button type="button" aria-pressed={withPutts} onClick={() => setWithPutts(!withPutts)}
              className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${withPutts ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
              {withPutts ? 'My putts ✓' : 'Add my putts'}
            </button>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-y-1 text-center" aria-label="Whole card">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-silver-400">
                  <th className="px-1 font-semibold">Hole</th>
                  <th className="px-1 font-semibold">Par</th>
                  {view.players.map((p) => <th key={p.id} className="px-1 align-bottom font-semibold text-white">{first(p.name)}{p.leftAfter !== null && <span data-testid="whole-left" className="mx-auto block w-12 text-[11px] leading-tight normal-case tracking-normal text-gold-400">{tr('Left after {n}', { n: p.leftAfter })}</span>}</th>)}
                  {withPutts && <th className="px-1 font-semibold text-gold-400">Putts</th>}
                </tr>
              </thead>
              <tbody>
                {view.holes.map((h, i) => (
                  <tr key={h.number}>
                    <th scope="row" className="display px-1 text-xl">{h.number}</th>
                    <td className="px-1 text-silver-300">{h.par}</td>
                    {view.players.map((p) => (
                      <td key={p.id} className="px-0.5">
                        <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`${p.name} hole ${h.number}`} value={gone(p, i) ? '' : grid[p.id]![i]} disabled={gone(p, i)} onChange={(e) => set(p.id, i, e.target.value)} className={cell} />
                      </td>
                    ))}
                    {withPutts && (
                      <td className="px-0.5">
                        <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`My putts hole ${h.number}`} value={putts[i]} onChange={(e) => setPutt(i, e.target.value)} className={`${cell} border-gold-400/40`} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <th scope="row" colSpan={2} className="px-1 text-left text-sm text-silver-300">Total</th>
                  {view.players.map((p) => {
                    const t = total(p);
                    return <td key={p.id} className="px-0.5" data-testid={`whole-total-${first(p.name)}`}><span className="block text-lg">{t.thru ? t.gross : '—'}</span><span className="block text-xs text-gold-400">{t.thru ? toParText(t.toPar) : ''}</span></td>;
                  })}
                  {withPutts && <td className="px-0.5 text-lg">{putts.reduce((t, v) => t + (Number(v) || 0), 0) || '—'}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-sm text-silver-300">More stats (fairways, greens, penalties and the rest) go in hole by hole.</p>
          {unsent > 0 && qs?.error && !qs.notOnPhone && (
            <p role="status" data-testid="whole-unsent" className="rounded bg-amber-400/20 px-2 py-1 text-sm font-semibold text-amber-200">
              ⏳ {unsent === 1 ? tr('1 change saved on this phone, sending when there’s signal') : tr('{n} changes saved on this phone, sending when there’s signal', { n: unsent })}
            </p>
          )}
          <QueueWarnings state={qs} failed={queue.current?.failed() ?? []} names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))}
            onDismiss={() => queue.current?.dismissFailed()}
            onUseMine={(f) => { queue.current?.useMine(f.entry.playerId, f.entry.hole, new Date().toISOString(), f.current?.at); setBase(withQueue); }} />
          <div className={`grid gap-2 ${state.allLeft ? '' : 'grid-cols-2'}`}>
            <button type="button" disabled={pending || !qs} onClick={() => void save(false)} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{saved ? 'Saved ✓' : 'Save'}</button>
            {!state.allLeft && <button type="button" disabled={pending || !qs || !state.canFinish} onClick={() => void save('full')} className="btn-gold min-h-[56px] disabled:opacity-50">Save and finish</button>}
          </div>
          {state.allLeft ? <EndRound disabled={pending || !qs} onEnd={() => void save('partial')} />
            : !state.canFinish && <p data-testid="still-needed" className="text-sm text-silver-300">{tr('Still needed: {list}', { list: byPlayer(view.order, state.missing).map((x) => `${x.name}: ${x.text}`).join(' · ') })}</p>}
        </>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </div>
  );
}

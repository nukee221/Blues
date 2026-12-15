'use client';
import { cardHoleKey } from '@/lib/roundHole';
import ScoreBox from '@/components/ScoreBox';
import HoleGps from '@/components/HoleGps';
import WeatherNowLine from '@/components/WeatherNowLine';
import { ClubRuleNote } from '@/components/ClubRuleNote';
import { maxOnHole, maxScoreLabel } from '@/lib/maxScore';
import RyderPanel from '@/components/RyderPanel';
import ClosestPinPanel from '@/components/ClosestPinPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { claimScorer, openGroup, saveScores, type GroupView } from '@/actions/scorecard';
import { unwrap } from '@/lib/actionResult';
import { SC } from '@/lib/scorecardCodes';
import { createScoreQueue, queueKey, type QueueState, type ScoreQueue } from '@/lib/scoreQueue';
import { extraScored, holeAt, holeStableford, liveMatch, netOnHole, nextExtraHole, playOrder, scoreRows } from '@/lib/scorecardView';
import { cardCompletion } from '@/lib/cardCompletion';
import { formatHandicap } from '@/lib/handicapFormat';
import Sign, { SignedBanner } from './Sign';
import TakeOver from './TakeOver';
import { fillScores, isNewer, loadCachedView, loadGroupView, pickNewer, saveCachedView, updateCachedCell } from '@/lib/viewCache';
import { haptic, scoreVault, vaultFor } from '@/lib/native';
import { useT } from '@/components/LangProvider';
import { QueueWarnings } from '@/components/QueueWarnings';
import { CorrectionNotices } from '@/components/CorrectionNotices';
import { pageStorage } from '@/lib/pageStorage';

const FLUSH_MS = 15_000;
const POLL_READONLY_MS = 10_000;
const POLL_SCORER_MS = 30_000; // the scorer still needs to learn about a lock or a hand-off
type Grid = Record<string, (number | null)[]>;

const copyGrid = (g: Grid): Grid => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, [...v]]));

/** Score slot for a hole number (extra hole 19 + k sits at holes.length + k). */
const slotOf = (view: GroupView, hole: number) =>
  hole > 18 ? view.holes.length + (hole - 19) : view.holes.findIndex((h) => h.number === hole);

/** Server scores with this device's unsent entries on top. */
function withPending(view: GroupView, queue: ScoreQueue | null): Grid {
  const grid = copyGrid(view.scores);
  for (const e of queue?.entries() ?? []) {
    const i = slotOf(view, e.hole);
    const row = grid[e.playerId];
    if (i >= 0 && row) {
      while (row.length <= i) row.push(null);
      row[i] = e.gross;
    }
  }
  return grid;
}

function firstOpenHole(view: GroupView, grid: Grid): number {
  const order = playOrder(view.holes, view.startHole);
  return order.find((i) => scoreRows(view).some((p) => !p.withdrawn && grid[p.id]?.[i] == null)) ?? order[0] ?? 0;
}

export default function Scorecard({ code, initial }: { code: string; initial: GroupView }) {
  const tr = useT();
  const [view, setView] = useState(initial);
  const [grid, setGrid] = useState<Grid>(() => copyGrid(initial.scores));
  const [idx, setIdx] = useState(() => firstOpenHole(initial, initial.scores));
  const [extrasShown, setExtrasShown] = useState(0);
  const [queueState, setQueueState] = useState<QueueState>({ pending: 0, sending: false, error: null, errorCode: null, dropped: 0, notOnPhone: 0, synced: 0 });
  const [offline, setOffline] = useState(false);
  const [gone, setGone] = useState(false);
  const [claimFor, setClaimFor] = useState(initial.scorerPlayerId ?? '');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const queueRef = useRef<ScoreQueue | null>(null);
  const storageRef = useRef<Storage | null>(null);
  const lastTs = useRef(0);
  const lastEditAt = useRef(0);
  const viewRef = useRef(initial);
  /** 0097: the server revision this phone has seen per `${playerId}:${slot}`; sent back with each edit. */
  const revsRef = useRef(new Map<string, number>());
  const learnRevisions = (v: GroupView) => {
    if (!v.revisions) return;
    for (const [pid, row] of Object.entries(v.revisions)) row.forEach((r, i) => { if (r != null) revsRef.current.set(`${pid}:${i}`, r); });
  };
  const [notices, setNotices] = useState<string[]>([]);

  const canEdit = view.isScorerDevice && !view.locked;
  const hole = holeAt(view.holes, idx);
  const extras = Math.max(extrasShown, extraScored(view.holes, grid));
  const slots = useMemo(
    () => [...playOrder(view.holes, view.startHole), ...Array.from({ length: extras }, (_, k) => view.holes.length + k)],
    [view.holes, view.startHole, extras],
  );
  const pos = Math.max(0, slots.indexOf(idx));

  /** Show `next` unless what is on screen is newer; never blank a score already shown. */
  const apply = useCallback((next: GroupView, startedAt: number) => {
    if (isNewer(viewRef.current, next)) return; // e.g. an old cached view while offline
    viewRef.current = next;
    learnRevisions(next);
    setView(next);
    // A tap landed while this read was in flight: keep the local grid, take the rest.
    if (lastEditAt.current > startedAt && next.isScorerDevice && !next.locked) return;
    setGrid((prev) => {
      const merged = { ...next, scores: fillScores(next.scores, prev) };
      return next.isScorerDevice && !next.locked ? withPending(merged, queueRef.current) : copyGrid(merged.scores);
    });
  }, []);

  const refresh = useCallback(async () => {
    const storage = storageRef.current;
    if (!storage) return;
    const startedAt = Date.now();
    const r = await loadGroupView(() => openGroup(code), storage, code);
    if (r.source === 'live' || r.source === 'cache') {
      setOffline(r.source === 'cache');
      apply(r.view, startedAt);
    } else if (r.source === 'offline') setOffline(true);
    else if (r.code === SC.notFound) setGone(true);
  }, [code, apply]);

  // Remember the hole on this phone (after it has been read back below, so the first render can't overwrite it).
  const holeRestored = useRef(false);
  useEffect(() => {
    if (!holeRestored.current) return;
    try { storageRef.current?.setItem(cardHoleKey(code), String(idx)); } catch { /* full or blocked */ }
  }, [code, idx]);

  // Browser-only state, once per code: storage, the queue, the cached view.
  useEffect(() => {
    const storage = pageStorage();
    storageRef.current = storage;
    const vault = vaultFor(queueKey(code));
    const q = createScoreQueue(storage, async (entries) => {
      const r = unwrap(await saveScores(code, entries));
      // What the server stored is now what this phone has seen. A score it kept instead of ours: show it.
      const v = viewRef.current;
      for (const a of [...(r.applied ?? []), ...(r.superseded ?? [])]) revsRef.current.set(`${a.playerId}:${slotOf(v, a.hole)}`, a.revision);
      const changed = (r.superseded ?? []).filter((x) => entries.some((e) => e.playerId === x.playerId && e.hole === x.hole && e.gross !== x.gross));
      if (changed.length) {
        const nameOf = (id: string) => v.players.find((p) => p.id === id)?.name ?? '?';
        const other = changed.filter((x) => x.by !== 'commissioner'); // the commissioner's show from the card itself
        if (other.length) setNotices((n) => [...n, ...other.map((x) => tr('Hole {n} for {name} was changed to {gross} on another phone', { n: x.hole, name: nameOf(x.playerId), gross: x.gross }))]);
        void refresh();
      }
      return r;
    }, {
      code,
      onChange: setQueueState,
      mirror: vault.mirror,
    });
    queueRef.current = q;
    vault.restoreInto(q);
    if (initial.isScorerDevice && !initial.locked) scoreVault.rememberRound(code, `/c/${code}`, initial.eventName);
    setQueueState((s) => ({ ...s, pending: q.pending() }));
    // Offline, `initial` is the stale render inside the service worker's cached HTML: start
    // from whichever of it and the cached view is newer, filling gaps from the other, with
    // this phone's unsent scores on top. The cache is only written if `initial` is newer.
    const cachedRaw = loadCachedView<GroupView>(storage, code);
    const cached = cachedRaw && cachedRaw.groupId === initial.groupId && cachedRaw.scores ? cachedRaw : null;
    saveCachedView(storage, code, initial);
    const base = pickNewer(initial, cached);
    const other = base === initial ? cached : initial;
    const merged = { ...base, scores: other ? fillScores(base.scores, other.scores) : base.scores };
    const start = merged.isScorerDevice && !merged.locked ? withPending(merged, q) : copyGrid(merged.scores);
    viewRef.current = base;
    learnRevisions(base);
    setView(base);
    setGrid(start);
    if (base !== initial) setIdx(firstOpenHole(base, start));
    // Back on the hole this phone was last on, when it is still a hole of this card.
    const last = Number(storage.getItem(cardHoleKey(code)) ?? NaN);
    if (Number.isInteger(last) && last >= 0 && last < base.holes.length) setIdx(last);
    holeRestored.current = true;
    // The server render could not set the device cookie; this call does, and folds in unsent entries.
    void refresh();
    return () => {
      queueRef.current = null;
    };
    // `initial` is deliberately not a dependency: it is the server render for this code,
    // and later views come from refresh().
  }, [code, refresh]);

  // Scorer: flush on reconnect and every 15 s.
  useEffect(() => {
    if (!canEdit) return;
    const flush = () => void queueRef.current?.flush().catch(() => {});
    flush();
    const timer = window.setInterval(flush, FLUSH_MS);
    window.addEventListener('online', flush);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', flush);
    };
  }, [canEdit]);

  // Everyone polls (anonymous code holders cannot use realtime under RLS): read-only
  // phones every 10 s, the scorer every 30 s; and on focus.
  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), view.isScorerDevice ? POLL_SCORER_MS : POLL_READONLY_MS);
    const onFocus = () => void refresh();
    const onVisible = () => document.visibilityState === 'visible' && void refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [view.isScorerDevice, refresh]);

  // A save refused for good (card signed, phone handed off): re-read who may edit.
  useEffect(() => {
    if (queueState.errorCode === SC.locked || queueState.errorCode === SC.notScorer) void refresh();
  }, [queueState.errorCode, refresh]);

  function bump(playerId: string, delta: 1 | -1) {
    if (!canEdit) return;
    const current = grid[playerId]?.[idx] ?? null;
    // The event's maximum score per hole (0046): the + button stops there.
    const pl = view.players.find((x) => x.id === playerId);
    const cap = Math.min(15, maxOnHole(view.maxScore ?? null, hole.par, hole.strokeIndex, pl?.playingHandicap ?? null, view.holes.length) ?? 15);
    put(playerId, current == null ? Math.min(hole.par, cap) : Math.min(cap, Math.max(1, current + delta)));
  }

  /** Set a score (from +/− or typed), never over the event's maximum for the hole. */
  function put(playerId: string, wanted: number) {
    if (!canEdit) return;
    const current = grid[playerId]?.[idx] ?? null;
    const pl = view.players.find((x) => x.id === playerId);
    const cap = Math.min(15, maxOnHole(view.maxScore ?? null, hole.par, hole.strokeIndex, pl?.playingHandicap ?? null, view.holes.length) ?? 15);
    const gross = Math.min(cap, Math.max(1, wanted));
    if (gross === current) return;
    lastEditAt.current = Date.now();
    setGrid((g) => {
      const next = copyGrid(g);
      const row = next[playerId]!;
      while (row.length <= idx) row.push(null);
      row[idx] = gross;
      return next;
    });
    const t = Math.max(Date.now(), lastTs.current + 1); // strictly increasing per device
    lastTs.current = t;
    // The revision this phone saw (0 = no score yet); left out when the server has no revisions yet (before 0097).
    const baseRevision = viewRef.current.revisions ? (revsRef.current.get(`${playerId}:${idx}`) ?? 0) : undefined;
    queueRef.current?.enqueue({ playerId, hole: hole.number, gross, clientTs: new Date(t).toISOString(), baseRevision });
    void haptic('light'); // a small tap in the store apps; nothing on the website
    // Keep the cached view in step, so a reload with no signal still shows this score.
    if (storageRef.current) updateCachedCell(storageRef.current, code, playerId, idx, gross);
  }

  async function claim() {
    if (!claimFor) return;
    setClaiming(true);
    setClaimError(null);
    try {
      const r = await claimScorer(code, claimFor);
      if (r.ok) await refresh();
      else {
        setClaimError(r.error);
        if (r.code === SC.otherDevice || r.code === SC.locked) await refresh();
      }
    } catch {
      setClaimError(tr("No signal. Try again when you have a connection."));
    } finally {
      setClaiming(false);
    }
  }

  function addExtraHole() {
    const slot = view.holes.length + extras;
    setExtrasShown(extras + 1);
    setIdx(slot);
  }

  if (gone) {
    return (
      <p role="alert" className="text-xl font-semibold text-brandred-500">
        {tr("This group no longer exists. Ask the commissioner for the current code.")}
      </p>
    );
  }

  const go = (step: 1 | -1) => setIdx(slots[(pos + step + slots.length) % slots.length]!);
  const match = view.kind === 'match' ? liveMatch(view, grid) : null;
  const extraOffer = canEdit ? nextExtraHole(view, grid, extrasShown) : null;
  const net = view.handicapMode === 'net';
  const sf = view.stableford ?? null;
  const quota = view.quota === true;
  // Quota points always use gross scores (the handicap is in the quota).
  const ptsMode: 'gross' | 'net' = quota ? 'gross' : view.handicapMode;
  const totals = (pid: string) => {
    let gross = 0;
    let nett = 0;
    let n = 0;
    let pts = 0;
    const ph = scoreRows(view).find((p) => p.id === pid)!.playingHandicap;
    view.holes.forEach((h, i) => {
      const g = grid[pid]?.[i];
      if (g == null) return;
      gross += g;
      nett += netOnHole(g, ph, h, view.holes.length).net!;
      if (sf) pts += holeStableford(g, ph, h, view.holes.length, ptsMode, sf) ?? 0;
      n += 1;
    });
    return { gross, net: nett, n, pts };
  };
  const completion = cardCompletion({ ...view, scores: grid });
  const assignedName = view.players.find((p) => p.id === view.scorerPlayerId)?.name;
  // Scores this phone queued but can no longer send (scoring moved to another phone, or the card
  // was signed): never dropped silently. `queueState.pending` re-renders this when the queue changes.
  const unsent = !canEdit && queueState.pending >= 0 ? (queueRef.current?.entries() ?? []) : [];
  const scorerName = view.hasScorerDevice && !view.locked ? assignedName : undefined;

  let status: string;
  if (view.locked) status = tr("Card is signed");
  else if (!view.isScorerDevice && queueState.pending > 0) status = tr('Not sent ({n})', { n: queueState.pending }) + (scorerName ? ` · ${tr('scoring moved to {name}', { name: scorerName })}` : '');
  else if (!view.isScorerDevice) status = offline ? tr("Offline · view only") : tr("View only · updates every 10 s");
  else if (queueState.pending > 0 && queueState.errorCode) status = `${tr('Not saved:')} ${tr(queueState.error ?? '')} (${queueState.pending})`;
  else if (queueState.pending > 0) status = tr('Waiting for signal ({n})', { n: queueState.pending });
  else status = 'Saved';
  const statusOk = status === 'Saved';

  // touch-manipulation: an iPhone takes a quick second tap as a double-tap zoom otherwise (Dave, Dec 10).
  const btn = 'flex min-h-[56px] min-w-[56px] touch-manipulation select-none items-center justify-center rounded-lg text-2xl font-bold';

  return (
    <div className="space-y-4 text-white">
      <header className="space-y-2">
        <div>
          <p className="eyebrow text-gold-400">
            Round {view.roundNumber} · {view.ryder ? tr("Ryder Cup 6-6-6") : view.kind === 'match' ? tr("Match play") : quota ? 'Quota' : sf ? 'Stableford' : tr("Stroke play")}
            {quota ? '' : net ? ' · net' : ' · gross'}
          </p>
          <h1 className="display mt-1 text-3xl">{view.eventName}</h1>
          {view.teeLabel && <p className="text-sm text-silver-300">{view.teeLabel}</p>}
        </div>
        <ClubRuleNote limit={view.clubLimit} />
        <p
          role="status"
          aria-live="polite"
          className={`inline-block rounded px-2 py-1 text-sm font-bold ${
            statusOk ? 'bg-gold-400 text-navy-950' : view.isScorerDevice && !view.locked ? (queueState.errorCode ? 'bg-brandred-600 text-white' : 'bg-paper text-navy-950') : 'bg-navy-800 text-silver-300'
          }`}
        >
          {status}
        </p>
      </header>

      {offline && view.isScorerDevice && !view.locked && !queueState.notOnPhone && (
        <p className="rounded-lg border-2 border-gold-400 bg-navy-800 p-2 text-base font-semibold">{tr("No signal: scores are kept on this phone and sent when it reconnects.")}</p>
      )}
      <CorrectionNotices code={code} corrections={view.corrections ?? []} others={notices} onDismissOthers={() => setNotices([])}
        names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))} />
      <QueueWarnings state={queueState} failed={queueState.dropped >= 0 ? (queueRef.current?.failed() ?? []) : []}
        names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))} onDismiss={() => queueRef.current?.dismissFailed()} />

      {view.locked && <SignedBanner view={view} />}
      {!view.locked && completion.complete && (
        <Sign code={code} view={view} pending={view.isScorerDevice ? queueState.pending : 0} onSigned={refresh} />
      )}

      {!view.isScorerDevice && !view.locked && (
        <section aria-label={tr("Scorer")} className="card-dark space-y-2 border-2 border-gold-400/70 p-3">
          {view.hasScorerDevice ? (
            <p className="text-lg font-semibold">
              {assignedName ? tr('{name} is keeping score. This card updates automatically.', { name: assignedName }) : tr('Another phone is keeping score. This card updates automatically.')}
            </p>
          ) : (
            <>
              <p className="text-lg font-semibold">
                {assignedName ? tr('{name} keeps score for this group.', { name: assignedName }) : tr("Who is keeping score on this phone?")}
              </p>
              {!assignedName && (
                <select
                  value={claimFor}
                  onChange={(e) => setClaimFor(e.target.value)}
                  aria-label={tr("Scorer")}
                  className="min-h-[56px] w-full rounded-lg border-2 border-white/30 bg-navy-900 text-white focus:border-gold-400 focus:outline-none px-3 text-lg"
                >
                  <option value="">{tr("Choose a player")}</option>
                  {view.players.filter((p) => !p.withdrawn).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={claim}
                disabled={!claimFor || claiming}
                className="btn-red w-full min-h-[56px] disabled:opacity-50"
              >
                {assignedName ? tr("I'm {name}: keep score on this phone", { name: assignedName }) : tr("Keep score on this phone")}
              </button>
            </>
          )}
          {claimError && (
            <p role="alert" className="text-lg font-semibold text-brandred-500">
              {claimError}
            </p>
          )}
          <TakeOver code={code} view={view} onDone={refresh} />
        </section>
      )}

      {unsent.length > 0 && (
        <section aria-label={tr("Not sent")} role="alert" className="space-y-2 rounded-xl border-4 border-brandred-500 bg-navy-800 p-3">
          <h2 className="display text-2xl text-brandred-500">
            {tr('Not sent ({n})', { n: unsent.length })}{scorerName ? ` — ${tr('scoring moved to {name}', { name: scorerName })}` : ''}
          </h2>
          <p className="text-base font-semibold">
            {scorerName
              ? tr('These scores were entered on this phone but never reached the card. Check them against the card and re-enter any that are missing on {name}’s phone.', { name: scorerName })
              : tr('These scores were entered on this phone but never reached the card. Check them against the card and re-enter any that are missing on the scorer phone.')}
          </p>
          <ul className="space-y-1 text-lg font-semibold">
            {unsent.map((e) => (
              <li key={`${e.playerId}:${e.hole}`}>
                {view.players.find((p) => p.id === e.playerId)?.name ?? 'Player'} · hole {e.hole}: {e.gross}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => queueRef.current?.clear()}
            className="min-h-[48px] w-full rounded-lg border-2 border-white/40 bg-transparent text-white text-lg font-bold"
          >
            I have re-entered these
          </button>
        </section>
      )}

      <section aria-label={tr('Hole {n}', { n: hole.number })} className="space-y-3">
        <div className="flex items-baseline justify-between rounded-xl border-b-4 border-gold-400 bg-navy-950 px-4 py-3 text-white">
          <h2 className="display text-5xl">
            {tr("Hole")} <span className="text-gold-grad">{hole.number}</span>
          </h2>
          <p className="font-label text-xl font-semibold uppercase tracking-wider text-silver-300">
            {tr('Par')} {hole.par} · {tr('SI')} {hole.strokeIndex}{view.maxScore ? ` · ${maxScoreLabel(view.maxScore)}` : ''}
          </p>
        </div>
        {hole.number > 18 && <p className="text-base font-semibold">Extra hole: played as hole {((hole.number - 1) % 18) + 1}.</p>}
        <HoleGps hole={((hole.number - 1) % 18) + 1} par={hole.par} geo={view.gps?.[((hole.number - 1) % 18) + 1]} />
        <WeatherNowLine w={view.weather} />

        <ul className="space-y-3">
          {scoreRows(view).map((p) => {
            const gross = grid[p.id]?.[idx] ?? null;
            const { strokes, net: n } = netOnHole(gross, p.playingHandicap, hole, view.holes.length);
            const t = totals(p.id);
            return (
              <li key={p.id} className="row-card p-3">
                <div className={canEdit ? 'space-y-2' : 'flex items-center justify-between gap-2'}>
                  <div className="min-w-0">
                    <p className="truncate text-xl font-bold">
                      {p.name}
                      {p.withdrawn && <span className="ml-2 rounded bg-silver-400 px-1.5 text-base text-navy-950">{tr("WD")}</span>}
                    </p>
                    {view.ryder && (
                      <p className={`eyebrow text-xs ${view.ryder.red.includes(p.id) ? 'text-red-400' : 'text-sky-300'}`}>{view.ryder.red.includes(p.id) ? 'Red' : 'Blue'}</p>
                    )}
                    {p.members ? (
                      <p className="text-sm text-silver-300">{p.members.join(' & ')} · team score</p>
                    ) : view.sides && (
                      <p className="eyebrow text-xs text-gold-400">{view.sides.find((sd) => sd.playerIds.includes(p.id))?.name}</p>
                    )}
                    <p className="text-sm font-semibold text-silver-300">
                      {net || quota ? `${tr('HCP')} ${formatHandicap(p.playingHandicap)}${strokes && !quota ? ` · ${tr('{n} here', { n: `${strokes > 0 ? '+' : ''}${strokes}` })}` : ''} · ` : ''}
                      {t.n
                        ? (quota
                            ? tr('{pts} of {quota} pts', { pts: t.pts, quota: 36 - p.playingHandicap })
                            : sf
                              ? `${t.pts} ${tr('pts')} · ${t.gross}`
                              : `${t.gross}${net ? ` (${tr('net')} ${t.net})` : ''}`) + ` ${tr('thru')} ${t.n}`
                        : quota
                          ? tr('Quota {n} pts', { n: 36 - p.playingHandicap })
                          : tr("No scores yet")}
                    </p>
                  </div>
                  <div className={`flex items-center gap-3 ${canEdit ? 'justify-between' : 'justify-end'}`}>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => bump(p.id, -1)}
                        aria-label={tr('{name} minus one', { name: p.name })}
                        className={`${btn} border-2 border-white/50 bg-transparent text-white`}
                      >
                        −
                      </button>
                    )}
                    <div className="w-16 text-center">
                      {canEdit ? (
                        <ScoreBox value={gross ?? null} label={`${p.name} gross`} onCommit={(v) => put(p.id, v)} className="font-black" />
                      ) : (
                        <span aria-label={`${p.name} gross`} className="block text-5xl font-black tabular-nums">
                          {gross ?? '–'}
                        </span>
                      )}
                      {sf && gross != null ? (
                        <span className="text-sm font-bold text-gold-400">
                          {holeStableford(gross, p.playingHandicap, hole, view.holes.length, ptsMode, sf)} pts
                        </span>
                      ) : (
                        net && n != null && <span className="text-sm font-bold text-gold-400">net {n}</span>
                      )}
                      {view.maxScore && gross != null && gross >= (maxOnHole(view.maxScore, hole.par, hole.strokeIndex, p.playingHandicap, view.holes.length) ?? 99) && (
                        <span className="block text-xs font-bold uppercase tracking-wider text-silver-300">{tr("Max")}</span>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => bump(p.id, 1)}
                        aria-label={tr('{name} plus one', { name: p.name })}
                        className={`${btn} bg-gold-400 text-navy-950`}
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {view.ctp?.holes.includes(hole.number) && (
          <ClosestPinPanel
            code={code}
            hole={hole.number}
            players={view.players.filter((p) => !p.withdrawn).map((p) => ({ id: p.id, name: p.name }))}
            mine={view.ctp.mine[hole.number] ?? null}
            leader={view.ctp.leaders[hole.number] ?? null}
            canEdit={canEdit}
            onSaved={() => void refresh()}
          />
        )}
        {view.ryder && (
          <RyderPanel holes={view.holes} scores={grid} lineup={view.ryder} names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))} hole={hole.number} />
        )}
        {match && (
          <p aria-live="polite" className="display rounded-xl bg-gold-400 px-4 py-3 text-center text-3xl text-navy-950">
            {match.label}
          </p>
        )}
        {extraOffer && (
          <button type="button" onClick={addExtraHole} className="btn-red w-full min-h-[56px] text-xl">
            {tr('Extra hole {n}', { n: extraOffer })}
          </button>
        )}
      </section>

      <nav aria-label={tr("Holes")} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => go(-1)} className={`${btn} border-2 border-white/50 bg-transparent font-label text-xl uppercase tracking-wider text-white`}>
            {tr("← Prev")}
          </button>
          <button type="button" onClick={() => go(1)} className={`${btn} bg-gold-400 font-label text-xl uppercase tracking-wider text-navy-950`}>
            {tr("Next →")}
          </button>
        </div>
        <details className="rounded-xl border-2 border-white/20 bg-navy-800/80">
          <summary className="eyebrow flex min-h-[48px] cursor-pointer items-center px-3 text-silver-300">{tr("Go to hole")}</summary>
          <div className="grid grid-cols-6 gap-2 p-2">
            {slots.map((i) => {
              const h = holeAt(view.holes, i);
              const active = scoreRows(view).filter((p) => !p.withdrawn);
              const done = active.length > 0 && active.every((p) => grid[p.id]?.[i] != null);
              const current = i === idx;
              return (
                <button
                  key={h.number}
                  type="button"
                  onClick={() => setIdx(i)}
                  aria-current={current ? 'true' : undefined}
                  aria-label={`${tr('Hole {n}', { n: h.number })}${done ? `, ${tr('scored')}` : ''}`}
                  className={`min-h-[48px] rounded text-lg font-bold ${
                    current ? 'bg-gold-400 text-navy-950' : done ? 'border-2 border-gold-400/70 bg-navy-600 text-white' : 'border-2 border-white/20 text-silver-300'
                  }`}
                >
                  {h.number}
                </button>
              );
            })}
          </div>
        </details>
      </nav>
    </div>
  );
}

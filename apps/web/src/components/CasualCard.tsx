'use client';
import { roundHoleKey } from '@/lib/roundHole';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createScoreQueue, type QueueState, type ScoreEntry, type ScoreQueue } from '@/lib/scoreQueue';
import { phoneClockBase, sendEverydayScores } from '@/lib/everydaySave';
import Link from 'next/link';
import { deleteRound, endRoundHere, finishRound, roundLatest, setPractice } from '@/actions/rounds';
import { nines, openingHole, rankIn, strokesOn, toParText, totals } from '@/lib/casualRound';
import { formatRoundDate } from '@/lib/time';
import type { CasualRoundView } from '@/lib/casualRoundServer';
import { StablefordGame } from '@/components/StablefordGame';
import { SkinsGame } from '@/components/SkinsGame';
import { NassauGame } from '@/components/NassauGame';
import { BestBallGame } from '@/components/BestBallGame';
import { ScrambleGame } from '@/components/ScrambleGame';
import { WolfGame } from '@/components/WolfGame';
import { RoundOtherGroups } from '@/components/OtherGroups';
import type { OtherGroup, Reaction } from '@/lib/otherGroupsServer';
import { VegasGame } from '@/components/VegasGame';
import { ShambleGame } from '@/components/ShambleGame';
import HoleGps, { GpsCredit } from '@/components/HoleGps';
import { useHoleScroll } from '@/lib/holeScroll';
import WeatherNowLine from '@/components/WeatherNowLine';
import { playedText } from '@/lib/weather';
import RoundClock, { NudgeAlert, PaceLine, TeeOff, clockPlaying, useRoundClock } from '@/components/RoundClock';
import EndRound from '@/components/EndRound';
import { leftEarlyError } from '@/lib/leftEarlyText';
import { byPlayer, pastLeft, roundCompletion, scrambleComplete } from '@/lib/roundCompletion';
import RoundLink from '@/components/RoundLink';
import RoundGroupEditor from '@/components/RoundGroupEditor';
import ScoreBox from '@/components/ScoreBox';
import { MoneyProvider, SettleUp } from '@/components/SettleUp';
import HoleStatsPanel from '@/components/HoleStatsPanel';
import { changedStats, EMPTY_STATS, overlayStats, penaltyText, type HoleStats, type StatKey } from '@/lib/golfStats';
import { useT } from '@/components/LangProvider';
import { QueueWarnings } from '@/components/QueueWarnings';
import { pageStorage } from '@/lib/pageStorage';
import { haptic } from '@/lib/native';

type Grid = Record<string, (number | null)[]>;
// touch-manipulation: on iPhone a quick second tap would otherwise be taken as a double-tap zoom and lost (Dave, Dec 10).
const btn = 'flex min-h-[56px] min-w-[56px] touch-manipulation select-none items-center justify-center rounded-lg text-2xl font-bold';

/** The hole this phone was last on, per round, so the card reopens there (Terry: it kept going back a hole). */
const holeKey = roundHoleKey;
/** My stats for holes with no score yet: kept on the phone until the score goes with them (a reload lost them). */
const draftKey = (id: string) => `hgt_stats_draft_round_${id}`;
function readDrafts(id: string): Record<string, HoleStats> {
  try {
    const v = JSON.parse(window.localStorage.getItem(draftKey(id)) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, HoleStats>) : {};
  } catch {
    return {};
  }
}
function writeDraft(id: string, hole: number, st: HoleStats | null) {
  try {
    const d = readDrafts(id);
    if (st) d[hole] = st;
    else if (!(hole in d)) return;
    else delete d[hole];
    if (Object.keys(d).length) window.localStorage.setItem(draftKey(id), JSON.stringify(d));
    else window.localStorage.removeItem(draftKey(id));
  } catch {
    // no storage: the stats still go with the score
  }
}

/** Scores tapped on this phone in the last 2 minutes: a page refresh that started before the tap can't undo them. */
type Recent = Map<string, { gross: number; at: number }>;
const RECENT_MS = 120_000;

/** Server scores with this phone's unsent ones, and its recent ones, on top. */
function merge(view: CasualRoundView, q: ScoreQueue | null, recent?: Recent): Grid {
  const g: Grid = Object.fromEntries(Object.entries(view.scores).map(([k, v]) => [k, [...v]]));
  const now = Date.now();
  for (const [k, r] of recent ?? []) {
    const [pid, hole] = k.split(':');
    const i = view.holes.findIndex((h) => h.number === Number(hole));
    if (now - r.at > RECENT_MS || i < 0 || !g[pid!]) { recent!.delete(k); continue; }
    if (g[pid!]![i] === r.gross) recent!.delete(k); // the server has it
    else g[pid!]![i] = r.gross;
  }
  for (const e of q?.entries() ?? []) {
    const i = view.holes.findIndex((h) => h.number === e.hole);
    if (i >= 0 && g[e.playerId] && (!e.statsOnly || g[e.playerId]![i] == null)) g[e.playerId]![i] = e.gross;
  }
  return g;
}

/** Players still playing; everyone if nobody is. */
const playing = (view: CasualRoundView) => {
  const on = view.players.filter((p) => p.leftAfter === null);
  return (on.length ? on : view.players).map((p) => p.id);
};

/** My own hole stats with this phone's unsent ones, and its stats for holes not scored yet, on top. */
function mergeStats(view: CasualRoundView, q: ScoreQueue | null, drafts: Record<string, HoleStats> = {}): (HoleStats | null)[] {
  const st = [...view.myStats];
  view.holes.forEach((h, i) => { if (st[i] == null && drafts[h.number]) st[i] = drafts[h.number]!; });
  for (const e of q?.entries() ?? []) {
    const i = view.holes.findIndex((h) => h.number === e.hole);
    if (i >= 0 && e.playerId === view.myRow && e.stats) st[i] = overlayStats(st[i], e.stats, e.fields);
  }
  return st;
}

/** The everyday-round scorecard: one hole at a time, GPS, +/− per player, saved on the phone first. */
export default function CasualCard({ view: fromPage, me, groups = [], reactions = [] }: { view: CasualRoundView; me: string; groups?: OtherGroup[]; reactions?: Reaction[] }) {
  const tr = useT();
  const router = useRouter();
  // The page's copy, then the 30-second check's newer ones.
  const [view, setView] = useState(fromPage);
  useEffect(() => setView(fromPage), [fromPage]);
  const restored = useRef(false);
  const queue = useRef<ScoreQueue | null>(null);
  const recent = useRef<Recent>(new Map());
  const [grid, setGrid] = useState<Grid>(() => merge(view, null));
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [stats, setStats] = useState<(HoleStats | null)[]>(() => mergeStats(view, null));
  const [qs, setQs] = useState<QueueState | null>(null);
  const [idx, setIdx] = useState(() => openingHole(view.holes, view.scores, playing(view), null));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [practice, setPracticeOn] = useState(view.practice);
  const practiceSeq = useRef(0);
  /** My stats for holes with no score yet (also on the phone, see readDrafts). */
  const drafts = useRef<Record<string, HoleStats>>({});
  useEffect(() => setPracticeOn(view.practice), [view.practice]);
  const hole = view.holes[idx]!;
  const n = view.holes.length;
  // In a scramble the scores are in the game below, so Next stays beside them.
  const { bar, alerts, go, resting } = useHoleScroll(idx, setIdx, !!view.scramble || (!!qs && (qs.unread || (qs.notOnPhone ?? 0) > 0)));

  useEffect(() => {
    const s = pageStorage();
    // Only this round's queue may update the card: an old round's late reply must not (HQ #26, card changes).
    let live = true;
    const q = createScoreQueue(s, (entries, keep) => sendEverydayScores(view.id, entries, keep), { code: `round_${view.id}`, clockBase: phoneClockBase, onChange: (st) => { if (live) setQs(st); } });
    queue.current = q;
    const g = merge(view, q, recent.current);
    setGrid(g);
    drafts.current = readDrafts(view.id);
    setStats(mergeStats(view, q, drafts.current));
    let last: number | null = null;
    try { last = Number(s.getItem(holeKey(view.id))) || null; } catch { /* none */ }
    setIdx(openingHole(view.holes, g, playing(view), last));
    restored.current = true;
    const flush = () => void q.flush().catch(() => {});
    flush();
    const t = window.setInterval(flush, 15000);
    window.addEventListener('online', flush);
    return () => { live = false; setQs(null); window.clearInterval(t); window.removeEventListener('online', flush); queue.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one queue per round
  }, [view.id]);

  // Another player in the group may be keeping score too: pick up the server's copy now and then.
  useEffect(() => {
    setGrid(merge(view, queue.current, recent.current));
    setStats(mergeStats(view, queue.current, drafts.current));
  }, [view]);
  // HQ #38: a change of mine lost to a newer one from another phone. Show what is saved, not my refused number.
  const refusals = (queue.current?.failed() ?? []).filter((f) => f.reason === 'stale').map((f) => `${f.entry.playerId}:${f.entry.hole}:${f.current?.at}`).join();
  useEffect(() => {
    if (!refusals) return;
    const stale = (queue.current?.failed() ?? []).filter((f) => f.reason === 'stale' && f.current);
    for (const f of stale) recent.current.delete(`${f.entry.playerId}:${f.entry.hole}`);
    setView((v) => ({ ...v, scores: Object.fromEntries(Object.entries(v.scores).map(([pid, xs]) => [pid, xs.map((g, i) => stale.find((f) => f.entry.playerId === pid && f.entry.hole === v.holes[i]!.number)?.current!.gross ?? g)])) }));
    roundLatest(view.id).then((r) => { if (r.ok) setView(r.data); }).catch(() => {}); // the stats too
  }, [refusals, view.id]);
  // Only when there is signal and the card is on screen, and never router.refresh(): with no signal a failed refresh
  // made Next reload the whole page, which is Android's offline dinosaur (Terry, Dec 2026).
  useEffect(() => {
    if (view.finished) return;
    let busy = false;
    const check = () => {
      if (busy || !navigator.onLine || document.visibilityState !== 'visible') return;
      busy = true;
      roundLatest(view.id).then((r) => { if (r.ok) setView(r.data); }).catch(() => {}).finally(() => { busy = false; });
    };
    const t = window.setInterval(check, 30000);
    return () => window.clearInterval(t);
  }, [view.finished, view.id]);
  useEffect(() => {
    if (!restored.current) return;
    try { window.localStorage.setItem(holeKey(view.id), String(hole.number)); } catch { /* no storage */ }
  }, [view.id, hole.number]);

  function bump(pid: string, delta: number) {
    const cur = grid[pid]?.[idx] ?? null;
    setScore(pid, cur == null ? hole.par : Math.min(20, Math.max(1, cur + delta)));
  }

  function setScore(pid: string, gross: number) {
    if (!queue.current) return; // HQ #26: inputs stay disabled until this round's queue is ready, so this is not reached
    recent.current.set(`${pid}:${hole.number}`, { gross, at: Date.now() });
    setGrid((g) => ({ ...g, [pid]: (g[pid] ?? []).map((v, k) => (k === idx ? gross : v)) }));
    void haptic('light'); // a small tap in the store apps; nothing on the website
    send({ playerId: pid, hole: hole.number, gross, clientTs: new Date().toISOString(), ...(pid === view.myRow ? takeDraft() : {}) });
  }

  /**
   * The stats I put in before this hole had a score go with it now. No others do: each was sent when it was tapped,
   * and sending it again with a new time could undo a newer one from another phone (HQ #38, #48).
   */
  function takeDraft(): { stats?: HoleStats; fields?: StatKey[] } {
    const d = view.myStats[idx] == null ? drafts.current[hole.number] : undefined;
    keepDraft(null);
    const fields = d ? changedStats(null, d) : [];
    return d && fields.length ? { stats: d, fields } : {};
  }
  function keepDraft(st: HoleStats | null) {
    if (st) drafts.current[hole.number] = st;
    else delete drafts.current[hole.number];
    writeDraft(view.id, hole.number, st);
  }

  function send(e: ScoreEntry) {
    // HQ #26: never a direct send without retry. Until the queue is ready the inputs are disabled.
    queue.current?.enqueue(e);
  }

  /** My own stats for this hole; saved with the score (the club off the tee can come first: it goes with the score). */
  function setStat(patch: Partial<HoleStats>) {
    if (!view.myRow) return;
    const gross = grid[view.myRow]?.[idx];
    const next = { ...(stats[idx] ?? EMPTY_STATS), ...patch };
    setStats((st) => st.map((v, k) => (k === idx ? next : v)));
    if (gross == null || !queue.current) return keepDraft(next);
    send({ playerId: view.myRow, hole: hole.number, gross, clientTs: new Date().toISOString(), stats: next, fields: [...new Set([...(takeDraft().fields ?? []), ...(Object.keys(patch) as StatKey[])])], statsOnly: true });
  }

  const bothNines = view.holes.some((h) => h.number <= 9) && view.holes.some((h) => h.number >= 10);
  const anyNet = view.players.some((p) => p.courseHandicap !== null);
  /** The card as shown and counted: a hole after someone left early is blank, whatever came in late (HQ #34). */
  const card = useMemo((): Grid => Object.fromEntries(view.players.map((p) => [p.id, (grid[p.id] ?? []).map((g, i) => (pastLeft(view.order, p.leftAfter, view.holes[i]!.number) ? null : g))])), [grid, view]);
  const sums = useMemo(() => Object.fromEntries(view.players.map((p) => [p.id, totals(view.holes, card[p.id] ?? [], p.courseHandicap)])), [card, view]);
  // Who is still playing and what is missing: the same rule as the server's Finish. A scramble-only round finishes once
  // every team has a score on every hole.
  const state = useMemo(() => roundCompletion({
    holes: view.holes.map((h) => h.number), order: view.order, players: view.players, scores: grid,
    scrambleDone: !!view.scramble && scrambleComplete(view.scramble.settings.teams.length, view.holes.length, view.scramble.scores),
  }), [grid, view]);
  const allIn = state.canFinish;
  /** Everyone still playing has a score on hole i. */
  const holeIn = (i: number) => state.active.length > 0 && state.active.every((id) => card[id]?.[i] != null);
  const clock = useRoundClock(view.finished ? null : view.clock, view.order, view.holes.filter((_, i) => holeIn(i)).map((h) => h.number));
  /** Send this phone's scores, then finish; `partial` ends a round everyone left. */
  const finish = (partial: boolean) => start(async () => {
    // HQ #26: send and check this phone's scores first; never finish over scores that are unsent or unknown.
    const q = queue.current;
    if (!q) return setMsg(tr('Getting the card ready…'));
    setMsg(null);
    if (q.pending() > 0 || q.unread()) await q.flush().catch(() => {});
    if (q.pending() > 0 || q.unread()) return setMsg(tr('Scores on this phone are not sent yet. Wait for them to send, then try again.'));
    const r = await (partial ? endRoundHere(view.id) : finishRound(view.id, true)).catch(() => null);
    if (!r) return setMsg(tr('Couldn’t save: check your signal and try again.'));
    if (!r.ok) {
      setMsg(leftEarlyError(tr, r));
      roundLatest(view.id).then((x) => { if (x.ok) setView(x.data); }).catch(() => {}); // another phone changed something: show it
      return;
    }
    router.refresh();
  });
  const unsent = qs?.pending ?? 0;
  // HQ #26: the queue for this round is ready (its saved scores looked at), and none of them is unknown.
  const ready = qs !== null;
  const unknown = !ready || qs.unread;
  // Only say scores are waiting when they really are (no signal): a normal save takes a second, and a banner that
  // came and went on every tap made the page jump (Dave, Dec 10).
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!unsent) { setSlow(false); return; }
    const t = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(t);
  }, [unsent]);

  const parText = tr('Par {par} · SI {si}', { par: hole.par, si: hole.strokeIndex });
  const paceOn = !!clock && !state.allLeft && clockPlaying(clock);
  const myGross = view.myRow ? (card[view.myRow]?.[idx] ?? null) : null;
  const iLeft = pastLeft(view.order, view.players.find((p) => p.id === view.myRow)?.leftAfter ?? null, hole.number);
  /** Scramble, Wolf and shamble are played in the Games section on every hole: nothing long goes between Next and them. */
  const holeGame = !!(view.scramble || view.wolf || view.shamble);
  const timer = (
    <>
      {clock && !state.allLeft && <RoundClock roundId={view.id} clock={clock} />}
      {!view.finished && <WeatherNowLine w={view.weather} />}
    </>
  );
  const myStats = view.myRow && (
    <section aria-label={tr('My stats · Hole {n}', { n: hole.number })} className="row-card mt-3 p-1">
      <HoleStatsPanel title={tr('My stats · Hole {n}', { n: hole.number })} par={hole.par} gross={myGross} stats={stats[idx] ?? EMPTY_STATS} disabled={view.finished || myGross == null || !ready} locked={view.finished || iLeft} onChange={setStat} mode={view.scoreEntry} bag={view.bag} bagSet={view.bagSet} />
    </section>
  );
  const followLink = view.followLink && <RoundLink roundId={view.id} link={view.followLink} onChange={(token) => setView((v) => ({ ...v, followLink: v.followLink && { ...v.followLink, token } }))} />;
  const practiceButton = (
    <button type="button" aria-pressed={practice} onClick={() => {
      // Flips at once and saves in the background; only the latest tap counts, and a failed save flips back.
      const next = !practice;
      const mine = ++practiceSeq.current;
      setPracticeOn(next);
      setMsg(null);
      void setPractice(view.id, next).then((r) => {
        if (mine !== practiceSeq.current) return;
        if (!r.ok) { setPracticeOn(!next); setMsg(tr(r.error)); } else router.refresh();
      }, () => { if (mine === practiceSeq.current) { setPracticeOn(!next); setMsg(tr("Couldn’t save: check your signal and try again.")); } });
    }} className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${practice ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
      {practice ? tr("Practice round ✓") : tr("Practice round")}
    </button>
  );
  const practiceNote = practice && <p className="text-sm text-silver-300" data-testid="practice-note">{tr("Practice: counts for your stats only, not your handicap, trophies or the feed.")}</p>;

  return (
    <div className={`space-y-2 ${resting ? 'pointer-events-none' : ''}`}>
      {/* What needs the golfer first, always open: scores not sent or refused, then a nudge. Changing hole never scrolls past them. */}
      <div ref={alerts} className="space-y-2 empty:hidden [&>*]:scroll-mt-[calc(env(safe-area-inset-top)+0.5rem)]">
        {unsent > 0 && (slow || qs?.error) && !qs?.notOnPhone && <p role="status" data-testid="waiting-scores" className="rounded bg-amber-400/20 px-2 py-1 text-sm font-semibold text-amber-200">{unsent} score{unsent === 1 ? '' : 's'} saved on this phone, sending when there’s signal</p>}
        <QueueWarnings state={qs} failed={qs && qs.dropped >= 0 ? (queue.current?.failed() ?? []) : []}
          names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))} onDismiss={() => queue.current?.dismissFailed()}
          onUseMine={(f) => {
            if (!f.entry.statsOnly) recent.current.set(`${f.entry.playerId}:${f.entry.hole}`, { gross: f.entry.gross, at: Date.now() });
            queue.current?.useMine(f.entry.playerId, f.entry.hole, new Date().toISOString(), f.current?.at);
            setGrid(merge(view, queue.current, recent.current));
            setStats(mergeStats(view, queue.current, drafts.current));
          }} />
        {!view.finished && view.clock && !state.allLeft && <NudgeAlert roundId={view.id} clock={view.clock} />}
      </div>

      {view.finished ? (
        <div>
          <p className="eyebrow text-gold-400">{tr('Everyday round')} · {formatRoundDate(view.playDate)}</p>
          <h1 className="display text-3xl">{view.courseName}</h1>
          <p className="text-silver-300">{tr('{tee} tees · {n} holes', { tee: view.teeName, n })}{tr(' · finished')}</p>
          <div className="mt-2">{practiceButton}</div>
          {practiceNote}
          {followLink}
          {view.played && <p className="text-sm text-silver-300" data-testid="played-weather">{tr("Played in")} <span className="font-semibold text-white">{playedText(view.played)}</span></p>}
        </div>
      ) : (
        <div data-testid="card-top">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="min-w-[8rem] flex-1">
              <h1 className="display text-lg leading-tight">{view.courseName}</h1>
              <p className="text-sm leading-tight text-silver-300">{tr('{tee} tees · {n} holes', { tee: view.teeName, n })}{practice && <> · <strong className="font-semibold text-white" data-testid="practice-on">{tr("Practice round")}</strong></>}</p>
            </div>
            <button type="button" aria-expanded={menu} aria-controls="round-menu" onClick={() => { setMenu(!menu); setEditing(false); }} className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${menu ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
              {tr("Round menu")} <span aria-hidden>{menu ? '▴' : '▾'}</span>
            </button>
          </div>
          {view.followLink?.token && <p className="text-sm font-semibold text-gold-400" data-testid="follow-on">{tr('Others can follow this round by link')}</p>}
          {menu && (
            <section id="round-menu" aria-label={tr("Round menu")} className="mt-2 space-y-2 rounded-xl border border-white/15 bg-navy-800 p-3">
              <p className="text-sm font-semibold text-gold-400">{tr('Everyday round')} · {formatRoundDate(view.playDate)}</p>
              <div className="flex flex-wrap items-center gap-2">
                {practiceButton}
                <Link href={`/rounds/${view.id}/card`} className="flex min-h-[44px] items-center rounded-lg border-2 border-white/30 px-3 text-sm font-semibold">{tr("Whole card")}</Link>
                <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${editing ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
                  {editing ? tr("Done editing") : tr("Edit group")}
                </button>
                <Link href="/rounds" className="flex min-h-[44px] items-center rounded-lg border-2 border-white/30 px-3 text-sm font-semibold">{tr("My rounds")}</Link>
              </div>
              {practiceNote}
              {editing && <RoundGroupEditor view={view} me={me} scores={grid} />}
              {followLink}
            </section>
          )}
        </div>
      )}

      {clock && !state.allLeft && <TeeOff roundId={view.id} clock={clock} />}

      <section aria-label={tr('Hole {n}', { n: hole.number })} className="space-y-2">
        <div ref={bar} data-testid="hole-bar" className="flex scroll-mt-[calc(env(safe-area-inset-top)+0.5rem)] flex-wrap items-center justify-between gap-x-3 rounded-xl border-b-4 border-gold-400 bg-navy-950 px-4 py-1.5 text-white">
          <h2 className="display text-4xl leading-none">{tr("Hole")} <span className="text-gold-grad">{hole.number}</span></h2>
          <p className={`font-label font-semibold uppercase leading-tight tracking-wider text-silver-300 ${paceOn ? 'mr-auto' : 'py-3 text-xl'}`}>
            {/* Two short lines beside the pace, one line without it. */}
            {paceOn ? parText.split(' · ').map((x, i) => <span key={x} className="block whitespace-nowrap">{i > 0 && <span className="sr-only"> · </span>}{x}</span>) : parText}
          </p>
          {paceOn && <PaceLine clock={clock} shown={hole.number} />}
        </div>
        {!view.finished && <HoleGps compact liveClub hole={hole.number} par={hole.par} geo={view.gps[hole.number]} />}
        <ul data-testid="player-rows" className="space-y-2">
          {view.players.map((p) => {
            const g = card[p.id]?.[idx] ?? null;
            const gone = pastLeft(view.order, p.leftAfter, hole.number);
            const t = sums[p.id]!;
            const st = p.courseHandicap === null ? 0 : strokesOn(p.courseHandicap, rankIn(view.holes, hole.strokeIndex), n);
            return (
              <li key={p.id} className="row-card space-y-1 px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="min-w-0 break-words text-xl font-bold">{p.name}{p.playerId === me ? ' (you)' : ''}{p.teeName ? <span className="ml-2 align-middle text-sm font-semibold text-gold-400" data-testid="player-tee">{p.teeName} tees</span> : null}</p>
                  {p.leftAfter !== null && <p data-testid="card-left" className="w-full font-semibold text-gold-400">{tr('Left after hole {n}', { n: p.leftAfter })}</p>}
                  <p className="text-sm font-semibold text-silver-300">
                    {p.courseHandicap !== null ? `${tr('HCP')} ${p.courseHandicap}${st ? ` · ${tr('{n} here', { n: `${st > 0 ? '+' : ''}${st}` })}` : ''} · ` : ''}
                    {t.thru ? `${t.gross} (${toParText(t.toPar)})${p.courseHandicap !== null ? ` · ${tr('net')} ${toParText(t.netToPar)}` : ''} ${tr('thru')} ${t.thru}` : tr("No scores yet")}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <button type="button" disabled={view.finished || !ready || gone} onClick={() => bump(p.id, -1)} aria-label={tr('{name} minus one', { name: p.name })} className={`${btn} border-2 border-white/50 text-white disabled:opacity-30`}>−</button>
                  <ScoreBox className="min-w-0" value={g} label={`${p.name} score`} disabled={view.finished || !ready || gone} onCommit={(v) => setScore(p.id, v)} />
                  <button type="button" disabled={view.finished || !ready || gone} onClick={() => bump(p.id, 1)} aria-label={tr('{name} plus one', { name: p.name })} className={`${btn} bg-gold-400 text-navy-950 disabled:opacity-30`}>+</button>
                </div>
                {p.id === view.myRow && penaltyText(stats[idx]) && (
                  <p data-testid="hole-penalty" className="rounded-lg border-2 border-brandred-500 bg-brandred-600/20 px-3 py-1 text-center font-semibold text-red-200">⚠ {penaltyText(stats[idx])}</p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <nav aria-label={tr("Holes")} data-testid="card-nav">
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => go((idx - 1 + n) % n)} className={`${btn} min-w-[8rem] flex-1 border-2 border-white/50 font-label text-xl uppercase tracking-wider text-white`}>{tr("← Prev")}</button>
          <button type="button" onClick={() => go((idx + 1) % n)} className={`${btn} min-w-[8rem] flex-1 bg-gold-400 font-label text-xl uppercase tracking-wider text-navy-950`}>{tr("Next →")}</button>
        </div>
        {!view.finished && view.gps[hole.number]?.green && <GpsCredit />}
        {!holeGame && myStats}
        {/* Six across; fewer when the phone's text is set large. */}
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(max(2.5rem,calc((100%-2.6rem)/6)),1fr))] gap-2">
          {view.holes.map((h, i) => {
            const done = state.allLeft ? view.players.some((p) => card[p.id]?.[i] != null) : holeIn(i);
            const pen = penaltyText(stats[i]);
            return (
              <button key={h.number} type="button" onClick={() => go(i)} aria-current={i === idx ? 'true' : undefined} aria-label={`${tr('Hole {n}', { n: h.number })}${done ? `, ${tr('scored')}` : ''}${pen ? `, ${pen}` : ''}`}
                className={`relative min-h-[48px] rounded px-0 text-lg font-bold ${i === idx ? 'bg-gold-400 text-navy-950' : done ? 'border-2 border-gold-400/70 bg-navy-600 text-white' : 'border-2 border-white/20 text-silver-300'}`}>
                {h.number}
                {pen && <span aria-hidden className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-brandred-500 ring-2 ring-navy-900" />}
              </button>
            );
          })}
        </div>
      </nav>

      {!holeGame && timer}

      {/* Out (front 9), In (back 9), Total and Net, in a small table (Stephen, Dec 2026). A 9-hole round shows Total and Net only. */}
      <section aria-label={tr("Totals")} className="row-card p-3">
        <table className="w-full table-fixed text-right tabular-nums">
          <thead>
            <tr className="font-label text-xs uppercase tracking-wider text-silver-300">
              <th scope="col" className="w-[38%] pb-1 text-left font-semibold"><span className="sr-only">{tr("Player")}</span></th>
              {bothNines && <th scope="col" className="pb-1 font-semibold">{tr("Out")}</th>}
              {bothNines && <th scope="col" className="pb-1 font-semibold">{tr("In")}</th>}
              <th scope="col" className="pb-1 font-semibold">{tr("Total")}</th>
              {anyNet && <th scope="col" className="pb-1 font-semibold">{tr("Net")}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {view.players.map((p) => {
              const t = sums[p.id]!;
              const nn = nines(view.holes, card[p.id] ?? []);
              return (
                <tr key={p.id} className="h-[48px]" data-testid="totals-row">
                  <th scope="row" className="truncate text-left font-semibold">
                    {p.name}
                    {t.thru > 0 && t.thru < n && <span className="block text-xs font-normal text-silver-300">thru {t.thru}</span>}
                  </th>
                  {bothNines && <td>{nn.out ?? '—'}</td>}
                  {bothNines && <td>{nn.in ?? '—'}</td>}
                  <td>{t.thru ? <><strong className="text-xl">{t.gross}</strong> <span className="block text-xs text-silver-300">{toParText(t.toPar)}</span></> : '—'}</td>
                  {anyNet && <td>{t.thru && p.courseHandicap !== null ? t.net : '—'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {view.gamesReady && (
        <section aria-label={tr("Games")} className="space-y-3">
          <MoneyProvider>
          <StablefordGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.stableford} finished={view.finished} />
          <SkinsGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.skins} finished={view.finished} />
          <NassauGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.nassau} finished={view.finished} />
          <BestBallGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.bestBall} finished={view.finished} />
          <WolfGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.wolf} finished={view.finished} holeIdx={idx} />
          <VegasGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.vegas} finished={view.finished} />
          <ShambleGame roundId={view.id} holes={view.holes} players={view.players} scores={card} game={view.shamble} finished={view.finished} holeIdx={idx} />
          <ScrambleGame roundId={view.id} holes={view.holes} players={view.players} game={view.scramble} finished={view.finished} holeIdx={idx} />
          <SettleUp players={view.players} me={me} course={view.courseName} finished={view.finished} />
          </MoneyProvider>
          <RoundOtherGroups roundId={view.id} groups={groups} reactions={reactions} />
        </section>
      )}

      {holeGame && <>{timer}{myStats}</>}

      {view.finished ? (
        <button type="button" disabled={pending} className="min-h-[48px] w-full rounded-lg border-2 border-white/30 font-semibold" onClick={() => start(async () => {
          const r = await finishRound(view.id, false);
          if (!r.ok) return setMsg(tr(r.error));
          router.refresh();
        })}>{tr("Reopen to fix a score")}</button>
      ) : state.allLeft ? (
        <EndRound disabled={pending || unsent > 0 || unknown} onEnd={() => finish(true)} />
      ) : (
        <>
          <button type="button" disabled={pending || !allIn || unsent > 0 || unknown} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => finish(false)}>
            {!ready ? tr('Getting the card ready…') : allIn ? tr("Finish round") : tr("Finish round (every hole needs a score)")}
          </button>
          {!allIn && <p data-testid="still-needed" className="text-sm text-silver-300">{tr('Still needed: {list}', { list: byPlayer(view.order, state.missing).map((x) => `${x.name}: ${x.text}`).join(' · ') })}</p>}
        </>
      )}
      {view.createdBy === me && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm(tr("Delete this round and its scores?"))) return;
          start(async () => {
            const r = await deleteRound(view.id);
            if (!r.ok) return setMsg(tr(r.error));
            queue.current?.clear();
            try { window.localStorage.removeItem(holeKey(view.id)); window.localStorage.removeItem(draftKey(view.id)); } catch { /* none */ }
            router.push('/rounds');
          });
        }}>{tr("Delete round")}</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </div>
  );
}

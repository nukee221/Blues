'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveGroups, sendRoundTeeSheet } from '@/actions/teeSheet';
import { ok, type ActionResult } from '@/lib/actionResult';
import { releaseScorer } from '@/actions/scorecard';
import { applyPairingRules, pairGroups, standingsGroups, standingsTeeOrder, type PairingMethod, type PairingRule, type StandingEntry } from '@/lib/groups';
import { formatHandicap } from '@/lib/handicapFormat';
import { addMinutes, startTimes, type StartPlan } from '@/lib/startTimes';

export type EditorPlayer = { id: string; name: string; registered: boolean; /** Handicap index; null = none. */ index?: number | null };
export type EditorGroup = {
  id?: string;
  teeTime: string; // HH:MM Central, '' = not set
  startHole: number;
  playerIds: string[];
  scorerPlayerId: string | null;
  code?: string | null;
  locked?: boolean;
  /** A phone has claimed this card's scorer role (the token itself never reaches the browser). */
  scorerDeviceHeld?: boolean;
};

const UNASSIGNED = -1;

/**
 * Move a player to group `to` (UNASSIGNED = out of groups). With `swapWith` (a player in another group, or
 * unassigned), the two trade places. A scorer who leaves their group is cleared.
 */
export function movePlayer(gs: EditorGroup[], pid: string, to: number, swapWith?: string | null): EditorGroup[] {
  const from = gs.findIndex((g) => g.playerIds.includes(pid));
  const other = swapWith && swapWith !== pid ? gs.findIndex((g) => g.playerIds.includes(swapWith)) : -2;
  const swap = !!swapWith && other !== -2 && other !== from;
  return gs.map((g, k) => {
    let ids = g.playerIds;
    if (swap) {
      if (k === from) ids = ids.map((x) => (x === pid ? swapWith! : x));
      else if (k === other) ids = ids.map((x) => (x === swapWith ? pid : x));
    } else {
      const without = ids.filter((x) => x !== pid);
      ids = k === to ? [...without, pid] : without;
    }
    return { ...g, playerIds: ids, scorerPlayerId: ids.includes(g.scorerPlayerId ?? '') ? g.scorerPlayerId : null };
  });
}

type Drag = { pid: string; x: number; y: number; over: string | null; swap: string | null };
type Press = { pid: string; x: number; y: number; touch: boolean; timer: number | null };
const btn = 'min-h-[44px] rounded px-3 font-semibold disabled:opacity-50';

const editable = (gs: EditorGroup[]) =>
  JSON.stringify(gs.map((g) => [g.id ?? null, g.teeTime, g.startHole, g.playerIds, g.scorerPlayerId]));

export default function TeeSheetEditor({
  roundId,
  eventStatus,
  players,
  initialGroups,
  rules = [],
  championIds = [],
  standings = null,
  slowIds = [],
}: {
  roundId: string;
  eventStatus: string;
  players: EditorPlayer[];
  initialGroups: EditorGroup[];
  /** Tour-wide pairing rules, applied by Make groups. */
  rules?: PairingRule[];
  /** Round 1: registered past champions, for "Put past champions together". */
  championIds?: string[];
  /** Later rounds: scores so far, for "By standings" (leaders tee off last). */
  standings?: StandingEntry[] | null;
  /** Players whose rounds run slow (Admin → Pace by player): flagged, and kept apart by Make groups. */
  slowIds?: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [groups, setGroups] = useState<EditorGroup[]>(initialGroups);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [method, setMethod] = useState<PairingMethod | 'standings'>(standings ? 'standings' : 'handicap');
  const [champsTogether, setChampsTogether] = useState(championIds.length > 1);
  const slow = useMemo(() => new Set(slowIds), [slowIds]);
  const slowInField = players.filter((p) => p.registered && slow.has(p.id));
  const [slowApart, setSlowApart] = useState(true);
  const [size, setSize] = useState(4);
  const [unmet, setUnmet] = useState<string[]>([]);
  const [madeGroups, setMadeGroups] = useState(false);
  // Drag and drop (press and hold on a phone), with undo for every move.
  const [drag, setDrag] = useState<Drag | null>(null);
  const [history, setHistory] = useState<EditorGroup[][]>([]);
  const press = useRef<Press | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const justDragged = useRef(false);
  // Start times: a shotgun if the saved groups all share one time on different holes.
  const [plan, setPlan] = useState<StartPlan>(() => {
    const first = initialGroups[0]?.teeTime ?? '';
    const shotgun = initialGroups.length > 1 && initialGroups.every((g) => g.teeTime === first) && initialGroups.some((g) => g.startHole !== 1);
    const second = initialGroups[1]?.teeTime;
    const gap = !shotgun && first && second ? (Number(second.slice(0, 2)) * 60 + Number(second.slice(3))) - (Number(first.slice(0, 2)) * 60 + Number(first.slice(3))) : 10;
    return { mode: shotgun ? 'shotgun' : 'interval', time: first, gap: [7, 8, 9, 10, 11, 12, 15].includes(gap) ? gap : 10 };
  });

  useEffect(() => {
    setGroups(initialGroups);
    setHistory([]);
  }, [initialGroups]);

  function commit(next: (gs: EditorGroup[]) => EditorGroup[]) {
    setGroups((gs) => {
      setHistory((h) => [...h.slice(-29), gs]);
      return next(gs);
    });
  }
  function undo() {
    setHistory((h) => {
      const prev = h[h.length - 1];
      if (prev) setGroups(prev);
      return h.slice(0, -1);
    });
  }

  // Where the finger or mouse is: a group (data-drop) and, if over a player in it, that player (data-swap).
  function targetAt(x: number, y: number): { over: string | null; swap: string | null } {
    const el = typeof document !== 'undefined' ? document.elementFromPoint(x, y) : null;
    const zone = el?.closest('[data-drop]') as HTMLElement | null;
    const chipEl = el?.closest('[data-swap]') as HTMLElement | null;
    return { over: zone?.dataset.drop ?? null, swap: chipEl?.dataset.swap ?? null };
  }
  function setDragBoth(d: Drag | null) {
    dragRef.current = d;
    setDrag(d);
  }
  function beginDrag(p: Press) {
    press.current = null;
    justDragged.current = true;
    setSelected(null);
    if (p.touch && typeof navigator !== 'undefined') navigator.vibrate?.(15);
    setDragBoth({ pid: p.pid, x: p.x, y: p.y, ...targetAt(p.x, p.y) });
  }
  function moveTo(x: number, y: number) {
    const p = press.current;
    if (p) {
      const far = Math.hypot(x - p.x, y - p.y);
      if (!p.touch && far > 6) beginDrag({ ...p, x, y });
      else if (p.touch && far > 10) {
        // a scroll, not a hold
        if (p.timer) window.clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    const d = dragRef.current;
    if (d) setDragBoth({ ...d, x, y, ...targetAt(x, y) });
  }
  function endDrag() {
    const p = press.current;
    if (p?.timer) window.clearTimeout(p.timer);
    press.current = null;
    const d = dragRef.current;
    if (!d) return;
    setDragBoth(null);
    if (d.over === null) return;
    const to = Number(d.over);
    const from = groups.findIndex((g) => g.playerIds.includes(d.pid));
    if (to === from && (!d.swap || d.swap === d.pid)) return;
    const name = (id: string) => byId.get(id)?.name ?? 'Player';
    commit((gs) => movePlayer(gs, d.pid, to, d.swap && d.swap !== d.pid ? d.swap : null));
    setNotice(
      d.swap && d.swap !== d.pid
        ? `Swapped ${name(d.pid)} and ${name(d.swap)}. Save groups to keep it.`
        : `Moved ${name(d.pid)} ${to === UNASSIGNED ? 'out of groups' : `to group ${to + 1}`}. Save groups to keep it.`,
    );
  }
  useEffect(() => {
    const onMove = (e: PointerEvent) => moveTo(e.clientX, e.clientY);
    const onUp = () => endDrag();
    const onTouch = (e: TouchEvent) => {
      if (!dragRef.current) return;
      e.preventDefault(); // hold the page still while dragging
      const t = e.touches[0];
      if (t) moveTo(t.clientX, t.clientY);
    };
    const onCancel = () => {
      if (!dragRef.current) endDrag();
    };
    // Near the top or bottom of the screen while dragging, the page scrolls so far-off groups come into reach.
    const auto = window.setInterval(() => {
      const d = dragRef.current;
      if (!d) return;
      const h = window.innerHeight;
      const step = d.y < 90 ? -14 : d.y > h - 150 ? 14 : 0;
      if (step) {
        window.scrollBy(0, step);
        setDragBoth({ ...d, ...targetAt(d.x, d.y) });
      }
    }, 30);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouch, { passive: false });
    window.addEventListener('touchend', onUp);
    return () => {
      window.clearInterval(auto);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouch);
      window.removeEventListener('touchend', onUp);
    };
  });

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const locked = initialGroups.some((g) => g.locked);
  const dirty = editable(groups) !== editable(initialGroups);
  const grouped = new Set(groups.flatMap((g) => g.playerIds));
  const unassigned = players.filter((p) => p.registered && !grouped.has(p.id));
  const canSend =
    !dirty && initialGroups.length > 0 && (eventStatus === 'registration_closed' || eventStatus === 'in_progress');
  const sentAlready = initialGroups.length > 0 && initialGroups.every((g) => g.code);

  function freeScorer(groupId: string) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await releaseScorer(groupId);
        if (!r.ok) {
          setError(r.error);
          return;
        }
        setNotice('Scorer phone freed: the scorer can now open the card on another phone.');
        router.refresh();
      } catch {
        setError('Could not free the scorer phone');
      }
    });
  }

  function update(i: number, patch: Partial<EditorGroup>) {
    setGroups((gs) => gs.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  }

  function moveSelected(to: number) {
    if (!selected) return;
    const pid = selected;
    commit((gs) => movePlayer(gs, pid, to));
    setSelected(null);
  }

  function makeGroups() {
    if (groups.some((g) => g.playerIds.length > 0) && !window.confirm('Replace the current groups? Nothing is saved until you tap Save groups.')) return;
    const field = players.filter((p) => p.registered).map((p) => ({ id: p.id, index: p.index ?? null }));
    let made: { groups: string[][]; unmet: PairingRule[] };
    const slowRules: PairingRule[] = slowApart
      ? slowInField.flatMap((x, i) => slowInField.slice(i + 1).map((y) => ({ a: x.id, b: y.id, kind: 'apart' as const })))
      : [];
    const all = [...rules, ...slowRules];
    if (method === 'standings') {
      const known = new Map((standings ?? []).map((e) => [e.id, e]));
      const order = standingsTeeOrder(field.map((p) => known.get(p.id) ?? { id: p.id, toPar: null, finishedAt: null }));
      // rules swap players next to each other in the standings, not by handicap
      made = applyPairingRules(standingsGroups(order, size), all, Object.fromEntries(order.map((id, i) => [id, i])));
    } else {
      made = applyPairingRules(
        pairGroups(field, { method, size, first: champsTogether ? championIds : [] }),
        all,
        Object.fromEntries(field.map((p) => [p.id, p.index])),
      );
    }
    const nm = (id: string) => byId.get(id)?.name ?? 'Player';
    setMadeGroups(true);
    setUnmet(made.unmet.filter((r) => !slowRules.includes(r)).map((r) => `${nm(r.a)} & ${nm(r.b)} ${r.kind === 'together' ? 'in the same group' : 'in different groups'}`));
    const times = startTimes(made.groups.length, plan);
    commit(() =>
      made.groups.map((playerIds, i) => ({
        ...times[i]!,
        playerIds,
        scorerPlayerId: null,
      })),
    );
    setSelected(null);
  }

  function addGroup() {
    const last = groups[groups.length - 1];
    const next =
      plan.mode === 'shotgun'
        ? { teeTime: last?.teeTime ?? plan.time, startHole: last ? (last.startHole % 18) + 1 : 1 }
        : { teeTime: last?.teeTime ? addMinutes(last.teeTime, plan.gap) : plan.time, startHole: 1 };
    setGroups((gs) => [...gs, { ...next, playerIds: [], scorerPlayerId: null }]);
  }

  function applyStartTimes() {
    const times = startTimes(groups.length, plan);
    setGroups((gs) => gs.map((g, i) => ({ ...g, ...times[i]! })));
  }

  function run(fn: () => Promise<ActionResult<string>>) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const result = await fn();
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setNotice(result.data);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong');
      }
    });
  }

  function save() {
    const nonEmpty = groups.filter((g) => g.playerIds.length > 0);
    run(async () => {
      const result = await saveGroups(
        roundId,
        nonEmpty.map((g) => ({
          ...(g.id ? { id: g.id } : {}),
          teeTime: g.teeTime || null,
          startHole: g.startHole,
          playerIds: g.playerIds,
          scorerPlayerId: g.scorerPlayerId,
        })),
      );
      return result.ok ? ok('Groups saved') : result;
    });
  }

  function send() {
    if (sentAlready && !window.confirm('Resend the tee sheet emails? Codes stay the same.')) return;
    run(async () => {
      const result = await sendRoundTeeSheet(roundId);
      if (!result.ok) return result;
      const { sent } = result.data;
      return ok(`Tee sheet sent to ${sent} player${sent === 1 ? '' : 's'}`);
    });
  }

  function chip(pid: string) {
    const p = byId.get(pid);
    const isSel = selected === pid;
    return (
      <button
        key={pid}
        type="button"
        data-swap={pid}
        disabled={locked || pending}
        aria-pressed={isSel}
        onClick={() => {
          if (justDragged.current) {
            justDragged.current = false;
            return;
          }
          setSelected(isSel ? null : pid);
        }}
        onPointerDown={(e) => {
          if (locked || pending || e.button > 0) return;
          justDragged.current = false;
          const touch = e.pointerType !== 'mouse';
          const pr: Press = { pid, x: e.clientX, y: e.clientY, touch, timer: null };
          if (touch) pr.timer = window.setTimeout(() => press.current === pr && beginDrag(pr), 300);
          press.current = pr;
        }}
        onContextMenu={(e) => e.preventDefault()}
        style={{ WebkitTouchCallout: 'none' }}
        className={`min-h-[44px] select-none rounded border px-3 text-left ${isSel ? 'border-green-700 bg-green-100' : 'bg-white'} ${p?.registered === false ? 'text-red-700' : ''} ${drag?.pid === pid ? 'opacity-40' : ''} ${drag && drag.swap === pid && drag.pid !== pid ? 'ring-4 ring-amber-400' : ''}`}
      >
        {p?.name ?? 'Unknown player'}
        {p && p.index !== undefined && <span className="ml-1 text-sm text-gray-600">{formatHandicap(p.index)}</span>}
        {p?.registered === false ? ' (not registered)' : ''}
        {slow.has(pid) && <span className="ml-1 rounded bg-amber-200 px-1 text-xs font-semibold text-amber-900">slow</span>}
      </button>
    );
  }

  function moveHere(target: number, label: string) {
    if (!selected || locked) return null;
    const here = target === UNASSIGNED ? !grouped.has(selected) : groups[target]?.playerIds.includes(selected);
    if (here) return null;
    return (
      <button type="button" onClick={() => moveSelected(target)} className={`${btn} w-full border border-dashed border-green-700 text-green-800`}>
        Move {byId.get(selected)?.name ?? 'player'} {label}
      </button>
    );
  }

  return (
    <div className="space-y-4">
      {locked && <p className="rounded bg-yellow-100 p-3">A scorecard in this round is locked or signed; groups can no longer change.</p>}
      {!locked && <p className="text-sm text-gray-700">Drag a player to another group, or onto a player to swap them (on a phone, press and hold the name first). Or tap a player, then a group’s “Move” button.</p>}
      {selected && <p className="text-sm text-gray-700">Tap a group&apos;s “Move” button to place the selected player.</p>}
      {drag && (
        <div aria-hidden="true" className="pointer-events-none fixed z-50 rounded border-2 border-green-700 bg-white px-3 py-2 font-semibold shadow-lg"
          style={{ left: Math.max(8, Math.min(drag.x - 80, (typeof window !== 'undefined' ? window.innerWidth : 400) - 220)), top: Math.max(8, drag.y - 70), width: 200 }}>
          {byId.get(drag.pid)?.name ?? 'Player'}
          {drag.swap && drag.swap !== drag.pid ? <span className="block text-xs font-normal text-gray-600">Swap with {byId.get(drag.swap)?.name ?? 'player'}</span> : null}
        </div>
      )}

      <section aria-labelledby="pairings-heading" className="space-y-3 rounded border p-3">
        <h2 id="pairings-heading" className="text-lg font-semibold">Make groups</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            Pair players
            <select
              value={method}
              disabled={locked || pending}
              onChange={(e) => setMethod(e.target.value as PairingMethod | 'standings')}
              className="block min-h-[44px] w-full rounded border px-2 text-base"
            >
              {standings && <option value="standings">By standings</option>}
              <option value="handicap">By handicap</option>
              <option value="balanced">Mixed handicaps</option>
              <option value="random">Random</option>
            </select>
          </label>
          <label className="text-sm">
            Players per group
            <select
              value={size}
              disabled={locked || pending}
              onChange={(e) => setSize(Number(e.target.value))}
              className="block min-h-[44px] w-full rounded border px-2 text-base"
            >
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-sm text-gray-600">
          {method === 'standings'
            ? 'Leaders tee off last. Ties: first in, last out (who finished the last round first goes off later).'
            : method === 'handicap'
            ? 'Similar handicaps play together, lowest first.'
            : method === 'balanced'
              ? 'Each group gets a mix of low and high handicaps.'
              : 'Groups are drawn at random.'}{' '}
          Uneven numbers make some groups one smaller.
        </p>
        {championIds.length > 0 && method !== 'standings' && (
          <label className="flex min-h-[44px] items-center gap-3">
            <input
              type="checkbox"
              checked={champsTogether}
              disabled={locked || pending}
              onChange={(e) => setChampsTogether(e.target.checked)}
              className="h-5 w-5"
            />
            <span>
              Put past champions together
              <span className="block text-sm text-gray-600">
                {championIds.map((id) => byId.get(id)?.name ?? 'Player').join(', ')}
              </span>
            </span>
          </label>
        )}
        {slowInField.length > 1 && (
          <label className="flex min-h-[44px] items-center gap-3">
            <input type="checkbox" checked={slowApart} disabled={locked || pending} onChange={(e) => setSlowApart(e.target.checked)} className="h-5 w-5" />
            <span>
              Keep slow players apart
              <span className="block text-sm text-gray-600">{slowInField.map((p) => p.name).join(', ')}</span>
            </span>
          </label>
        )}
        <button type="button" onClick={makeGroups} disabled={locked || pending} className={`${btn} w-full bg-green-700 text-white`}>
          Make groups
        </button>
        {rules.length > 0 && unmet.length === 0 && (
          <p className="text-sm text-gray-600">
            {madeGroups
              ? 'All pairing rules were followed.'
              : `Make groups will follow your ${rules.length === 1 ? 'pairing rule' : `${rules.length} pairing rules`}.`}{' '}
            They are listed at the bottom of the page.
          </p>
        )}
        {unmet.length > 0 && (
          <p role="alert" className="rounded bg-yellow-100 p-2 text-sm">
            Couldn’t follow every pairing rule: {unmet.join('; ')}. You can move players by hand.
          </p>
        )}
      </section>

      <section aria-labelledby="start-heading" className="space-y-3 rounded border p-3">
        <h2 id="start-heading" className="text-lg font-semibold">Start times</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Start">
          {(['interval', 'shotgun'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={plan.mode === m}
              disabled={locked || pending}
              onClick={() => setPlan((p) => ({ ...p, mode: m }))}
              className={`${btn} border ${plan.mode === m ? 'border-green-700 bg-green-700 text-white' : 'bg-white'}`}
            >
              {m === 'interval' ? 'Tee times' : 'Shotgun'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            {plan.mode === 'interval' ? 'First tee time' : 'Shotgun time'}
            <input
              type="time"
              value={plan.time}
              disabled={locked || pending}
              onChange={(e) => setPlan((p) => ({ ...p, time: e.target.value }))}
              className="block min-h-[44px] w-full rounded border px-2 text-base"
            />
          </label>
          {plan.mode === 'interval' && (
            <label className="text-sm">
              Minutes between groups
              <select
                value={plan.gap}
                disabled={locked || pending}
                onChange={(e) => setPlan((p) => ({ ...p, gap: Number(e.target.value) }))}
                className="block min-h-[44px] w-full rounded border px-2 text-base"
              >
                {[7, 8, 9, 10, 11, 12, 15].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="text-sm text-gray-600">
          {plan.mode === 'interval'
            ? 'Groups go off hole 1 in order, one after another.'
            : 'Everyone starts at the same time: group 1 on hole 1, group 2 on hole 2, and so on.'}{' '}
          Make groups uses these too.
        </p>
        <button
          type="button"
          onClick={applyStartTimes}
          disabled={locked || pending || groups.length === 0 || !plan.time}
          className={`${btn} w-full border border-green-700 text-green-800`}
        >
          Set start times for {groups.length} group{groups.length === 1 ? '' : 's'}
        </button>
      </section>

      <section data-drop={UNASSIGNED} className={`space-y-2 rounded p-1 ${drag?.over === String(UNASSIGNED) ? 'bg-green-50 ring-2 ring-green-700' : ''}`}>
        <h2 className="text-lg font-semibold">Unassigned ({unassigned.length})</h2>
        <div className="flex flex-wrap gap-2">{unassigned.map((p) => chip(p.id))}</div>
        {moveHere(UNASSIGNED, 'out of groups')}
      </section>

      {groups.map((g, i) => (
        <section key={g.id ?? `new-${i}`} data-drop={i} className={`space-y-2 rounded border p-3 ${drag?.over === String(i) ? 'border-green-700 bg-green-50 ring-2 ring-green-700' : ''}`}>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Group {i + 1}</h3>
            {g.code && <span className="font-mono text-lg tracking-widest" aria-label="Group code">{g.code}</span>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">
              Tee time
              <input
                type="time"
                value={g.teeTime}
                disabled={locked}
                onChange={(e) => update(i, { teeTime: e.target.value })}
                className="block min-h-[44px] w-full rounded border px-2 text-base"
              />
            </label>
            <label className="text-sm">
              Start hole
              <select
                value={g.startHole}
                disabled={locked}
                onChange={(e) => update(i, { startHole: Number(e.target.value) })}
                className="block min-h-[44px] w-full rounded border px-2 text-base"
              >
                {Array.from({ length: 18 }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">{g.playerIds.map((pid) => chip(pid))}</div>
          {g.playerIds.filter((pid) => slow.has(pid)).length > 1 && (
            <p className="rounded bg-amber-100 p-2 text-sm font-semibold text-amber-900">{g.playerIds.filter((pid) => slow.has(pid)).length} slow players in this group</p>
          )}
          {g.playerIds.length === 0 && <p className="text-sm text-gray-500">Empty: removed on save.</p>}
          <label className="block text-sm">
            Scorer
            <select
              value={g.scorerPlayerId ?? ''}
              disabled={locked}
              onChange={(e) => update(i, { scorerPlayerId: e.target.value || null })}
              className="block min-h-[44px] w-full rounded border px-2 text-base"
            >
              <option value="">No scorer yet</option>
              {g.playerIds.map((pid) => (
                <option key={pid} value={pid}>
                  {byId.get(pid)?.name ?? pid}
                </option>
              ))}
            </select>
          </label>
          {g.id && g.scorerDeviceHeld && !g.locked && (
            <button
              type="button"
              disabled={pending}
              onClick={() => freeScorer(g.id!)}
              className={`${btn} border border-slate-900`}
            >
              Free scorer phone (hand-off)
            </button>
          )}
          {g.id && (
            <Link href={`/admin/cards/${g.id}`} className={`${btn} flex items-center justify-center border border-green-700 text-green-800`}>
              {g.locked ? 'Scorecard (signed)' : 'Scorecard'}
            </Link>
          )}
          {moveHere(i, `to group ${i + 1}`)}
        </section>
      ))}

      <button type="button" onClick={addGroup} disabled={locked || pending} className={`${btn} w-full border`}>
        Add group
      </button>

      <div className="sticky bottom-0 space-y-2 bg-white py-2">
        {error && <p className="text-red-700" role="alert">{error}</p>}
        {notice && <p className="text-green-800" role="status">{notice}</p>}
        {history.length > 0 && !locked && (
          <button type="button" onClick={undo} disabled={pending} className={`${btn} w-full border border-slate-900`}>
            Undo last change
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={save} disabled={locked || pending || !dirty} className={`${btn} bg-green-700 text-white`}>
            Save groups
          </button>
          <button type="button" onClick={send} disabled={pending || !canSend} className={`${btn} border border-green-700 text-green-800`}>
            {sentAlready ? 'Resend tee sheet' : 'Send tee sheet'}
          </button>
        </div>
        {dirty && <p className="text-sm text-gray-600">Save before sending.</p>}
        {eventStatus !== 'registration_closed' && eventStatus !== 'in_progress' && (
          <p className="text-sm text-gray-600">Close registration before sending the tee sheet.</p>
        )}
      </div>
    </div>
  );
}

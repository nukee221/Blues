/** Ryder Cup 6-6-6 (docs/formats/ryder-cup.md): Red v Blue. */
export type RcTeam = 'red' | 'blue';
const other = (t: RcTeam): RcTeam => (t === 'red' ? 'blue' : 'red');

/** The team making pick `n` (1-based) in the snake: first team 1, other 2–3, first 4–5, other 6–7, … */
export function snakeTeam(n: number, first: RcTeam): RcTeam {
  if (n <= 1) return first;
  return Math.floor((n - 2) / 2) % 2 === 0 ? other(first) : first;
}

export type RcPick = { playerId: string; team: RcTeam; pickNo: number };
export type DraftState = {
  /** Captain first, then picks in order. */
  red: string[];
  blue: string[];
  /** Registered players not on a team yet, in field order. */
  available: string[];
  nextPick: number;
  /** The team to pick now; null once the draft is done. */
  onClock: RcTeam | null;
  done: boolean;
};

/** The draft so far: captains on their teams, picks in order, who is left and whose turn it is. */
export function draftState(field: string[], captains: { red: string; blue: string }, picks: RcPick[], first: RcTeam): DraftState {
  const ordered = [...picks].sort((a, b) => a.pickNo - b.pickNo);
  const red = [captains.red, ...ordered.filter((p) => p.team === 'red').map((p) => p.playerId)];
  const blue = [captains.blue, ...ordered.filter((p) => p.team === 'blue').map((p) => p.playerId)];
  const taken = new Set([...red, ...blue]);
  const available = field.filter((id) => !taken.has(id));
  const nextPick = ordered.length + 1;
  const done = available.length === 0;
  return { red, blue, available, nextPick, onClock: done ? null : snakeTeam(nextPick, first), done };
}

/**
 * One tee time's lineup: the first-pick team's pair (A, B), then the other team's answer: secondA plays
 * the singles (13–18) against firstA, secondB against firstB. Null until submitted.
 */
export type LineupSlot = { slot: number; firstA: string | null; firstB: string | null; secondA: string | null; secondB: string | null };
export type LineupState = {
  /** Tee times: team size / 2. */
  slots: number;
  /** The tee time being set, or null when done. */
  slot: number | null;
  /** Whose turn: the first-pick team sends a pair, then the other team answers. */
  turn: 'first' | 'second' | null;
  firstLeft: string[];
  secondLeft: string[];
  done: boolean;
};

/** Where the lineups stand: tee times are set in order, first-pick team then the other team. */
export function lineupState(firstTeam: string[], secondTeam: string[], rows: LineupSlot[]): LineupState {
  const slots = Math.floor(Math.min(firstTeam.length, secondTeam.length) / 2);
  const bySlot = new Map(rows.map((r) => [r.slot, r]));
  const used = new Set(rows.flatMap((r) => [r.firstA, r.firstB, r.secondA, r.secondB]).filter((x): x is string => !!x));
  const firstLeft = firstTeam.filter((p) => !used.has(p));
  const secondLeft = secondTeam.filter((p) => !used.has(p));
  for (let k = 1; k <= slots; k++) {
    const r = bySlot.get(k);
    if (!r || !r.firstA || !r.firstB) return { slots, slot: k, turn: 'first', firstLeft, secondLeft, done: false };
    if (!r.secondA || !r.secondB) return { slots, slot: k, turn: 'second', firstLeft, secondLeft, done: false };
  }
  return { slots, slot: null, turn: null, firstLeft, secondLeft, done: true };
}

/** A tee time: Red's pair, Blue's pair, and the two singles matchups (Red player, Blue player). */
export type RyderLineup = { red: [string, string]; blue: [string, string]; singles: [[string, string], [string, string]] };
export type SegmentKey = 'bestBall' | 'altShot' | 'singles1' | 'singles2';
export type Segment = {
  key: SegmentKey;
  /** Holes (numbers) of the segment. */
  holes: [number, number];
  /** > 0 Red leads, < 0 Blue leads. */
  up: number;
  thru: number;
  finished: boolean;
  winner: RcTeam | 'halved' | null;
  label: string;
};

/**
 * The four 6-hole matches of a 6-6-6 tee time (gross): best ball 1–6 and modified alternate shot 7–12
 * (each team's better ball; each player's row holds the ball they teed off with), then two singles 13–18.
 * A hole counts once every ball in that match has a score. Won when one side leads by more than the holes
 * left; level after 6 is halved. Points: 1 for a win, ½ each for a halve, once a segment is finished.
 * `scores` is gross per player, index = position of the hole in `holes`.
 */
export function ryderSegments(
  holes: { number: number }[],
  scores: Record<string, (number | null)[]>,
  lineup: RyderLineup,
): { segments: Segment[]; red: number; blue: number; complete: boolean } {
  const at = (pid: string, n: number) => {
    const i = holes.findIndex((h) => h.number === n);
    return i < 0 ? null : scores[pid]?.[i] ?? null;
  };
  const match = (key: SegmentKey, from: number, redIds: string[], blueIds: string[]): Segment => {
    let up = 0;
    let thru = 0;
    for (let n = from; n < from + 6; n++) {
      const r = redIds.map((id) => at(id, n));
      const b = blueIds.map((id) => at(id, n));
      if ([...r, ...b].some((x) => x == null)) break;
      const rBest = Math.min(...(r as number[]));
      const bBest = Math.min(...(b as number[]));
      if (rBest < bBest) up += 1;
      else if (bBest < rBest) up -= 1;
      thru += 1;
      const left = 6 - thru;
      if (Math.abs(up) > left) {
        const side: RcTeam = up > 0 ? 'red' : 'blue';
        const name = side === 'red' ? 'Red' : 'Blue';
        return { key, holes: [from, from + 5], up, thru, finished: true, winner: side, label: `${name} wins ${left === 0 ? `${Math.abs(up)} UP` : `${Math.abs(up)}&${left}`}` };
      }
    }
    if (thru === 6) return { key, holes: [from, from + 5], up, thru, finished: true, winner: 'halved', label: 'Halved' };
    const label = thru === 0 ? 'Not started' : up === 0 ? `AS thru ${thru}` : `${up > 0 ? 'Red' : 'Blue'} ${Math.abs(up)} UP thru ${thru}`;
    return { key, holes: [from, from + 5], up, thru, finished: false, winner: null, label };
  };
  const segments = [
    match('bestBall', 1, lineup.red, lineup.blue),
    match('altShot', 7, lineup.red, lineup.blue),
    match('singles1', 13, [lineup.singles[0][0]], [lineup.singles[0][1]]),
    match('singles2', 13, [lineup.singles[1][0]], [lineup.singles[1][1]]),
  ];
  let red = 0;
  let blue = 0;
  for (const s of segments) {
    if (s.winner === 'red') red += 1;
    else if (s.winner === 'blue') blue += 1;
    else if (s.winner === 'halved') {
      red += 0.5;
      blue += 0.5;
    }
  }
  return { segments, red, blue, complete: segments.every((s) => s.finished) };
}

export type RyderTeeTime = { lineup: RyderLineup; segments: Segment[] };

/** Red and Blue points over every tee time (finished segments: 1 a win, ½ each a halve). */
export function ryderTotals(teeTimes: RyderTeeTime[]): { red: number; blue: number } {
  let red = 0;
  let blue = 0;
  for (const t of teeTimes) {
    for (const s of t.segments) {
      if (s.winner === 'red') red += 1;
      else if (s.winner === 'blue') blue += 1;
      else if (s.winner === 'halved') {
        red += 0.5;
        blue += 0.5;
      }
    }
  }
  return { red, blue };
}

/**
 * Season points: each player earns `perPoint` for every match point they won (best ball and alt shot
 * points go to both partners, a singles point to that player; a halve is ½), plus `bonus` for each
 * player on the winning team. Rounded to 2 decimals.
 */
export function ryderAwards(teeTimes: RyderTeeTime[], perPoint: number, bonus: number, winner: RcTeam): { playerId: string; points: number }[] {
  const won = new Map<string, number>();
  const team = new Map<string, RcTeam>();
  const add = (id: string, n: number) => won.set(id, (won.get(id) ?? 0) + n);
  for (const t of teeTimes) {
    for (const id of t.lineup.red) team.set(id, 'red');
    for (const id of t.lineup.blue) team.set(id, 'blue');
    for (const s of t.segments) {
      if (!s.winner) continue;
      const share = (side: RcTeam) => (s.winner === side ? 1 : s.winner === 'halved' ? 0.5 : 0);
      if (s.key === 'bestBall' || s.key === 'altShot') {
        for (const id of t.lineup.red) add(id, share('red'));
        for (const id of t.lineup.blue) add(id, share('blue'));
      } else {
        const [r, b] = t.lineup.singles[s.key === 'singles1' ? 0 : 1];
        add(r, share('red'));
        add(b, share('blue'));
      }
    }
  }
  return [...team.entries()].map(([playerId, side]) => ({
    playerId,
    points: Math.round(((won.get(playerId) ?? 0) * perPoint + (side === winner ? bonus : 0)) * 100) / 100,
  }));
}

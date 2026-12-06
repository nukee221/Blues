import { fourBallStrokes, matchStatus, matchStrokes, stablefordPoints, strokesOnHole, type HoleInfo, type MatchState, type StablefordTable } from '@hgt/scoring';

/** Hole indexes in playing order, starting from the group's start hole (shotgun starts). */
export function playOrder(holes: HoleInfo[], startHole: number): number[] {
  const start = Math.max(0, holes.findIndex((h) => h.number === startHole));
  return holes.map((_, i) => (start + i) % holes.length);
}

/** Strokes a player receives on a hole and the resulting net (null when no gross yet). */
export function netOnHole(gross: number | null, playingHandicap: number, hole: HoleInfo, holeCount: number) {
  const strokes = strokesOnHole(playingHandicap, hole.strokeIndex, holeCount);
  return { strokes, net: gross == null ? null : gross - strokes };
}

/** Stableford points for one hole (net or gross, the event's mode); null before a score is entered. */
export function holeStableford(
  gross: number | null,
  playingHandicap: number,
  hole: HoleInfo,
  holeCount: number,
  mode: 'gross' | 'net',
  table: StablefordTable,
): number | null {
  if (gross == null) return null;
  const score = mode === 'net' ? netOnHole(gross, playingHandicap, hole, holeCount).net! : gross;
  return stablefordPoints(score - hole.par, table);
}

/** Replace matchStatus's A/B with names: "Alex 2 UP thru 5", "Alex wins 3&2", "AS thru 4". */
export function matchLabel(state: MatchState, aName: string, bName: string): string {
  const name = (side: string) => (side === 'A' ? aName : bName);
  if (/^[AB] /.test(state.label)) return state.label.replace(/^[AB]/, name);
  if (state.finished && (state.winner === 'A' || state.winner === 'B')) return `${name(state.winner)} wins ${state.label}`;
  return state.label;
}

/**
 * The hole shown in a score slot. Slots below holes.length are the tee's holes; slot
 * holes.length + k is match extra hole 19 + k, played as tee hole ((n - 1) % 18) + 1.
 */
export function holeAt(holes: HoleInfo[], slot: number): HoleInfo {
  if (slot < holes.length) return holes[slot]!;
  const number = 19 + (slot - holes.length);
  const base = holes.find((h) => h.number === ((number - 1) % 18) + 1) ?? holes[(number - 1) % holes.length]!;
  return { number, par: base.par, strokeIndex: base.strokeIndex };
}

/** One side of a team match card: the team and its players on the card. */
export type MatchSide = {
  teamId: string;
  name: string;
  playerIds: string[];
  /**
   * Scramble / alternate shot: one ball per team. The team's score is entered on its first player
   * (playerIds[0]) and plays off this team handicap. Absent = best ball (each player scores).
   */
  teamHandicap?: number;
};

/** The player whose row holds a one-ball team's score. */
export const teamScorer = (side: MatchSide) => side.playerIds[0]!;
/** One score per team: a scramble / alternate-shot match card (two teams), or a member/guest stroke card (any teams). */
export const oneBall = (sides: MatchSide[] | null | undefined) => !!sides && sides.length >= 1 && sides.every((s) => s.teamHandicap !== undefined);

type MatchInput = {
  players: { id: string; name: string; playingHandicap: number }[];
  holes: HoleInfo[];
  startHole: number;
  matchStrokes: 'full' | 'offLow';
  /** Team (best ball) match: the two sides. Absent/null = a two-player match. */
  sides?: MatchSide[] | null;
  /** Pod (round-robin) match: all square after 18 is halved; no extra holes. */
  allowHalve?: boolean;
};

/** Number of extra-hole slots that hold any score. */
export function extraScored(holes: HoleInfo[], scores: Record<string, (number | null)[]>): number {
  let n = 0;
  for (const row of Object.values(scores)) {
    for (let i = holes.length; i < row.length; i++) if (row[i] != null) n = Math.max(n, i - holes.length + 1);
  }
  return n;
}

/**
 * Live match label for a two-player match card, or null when the card is not a match.
 * Regulation holes count in playing order from the start hole, then extra holes 19, 20, ...
 * (allowExtraHoles: all square after 18 continues instead of halving).
 */
export function liveMatch(view: MatchInput, scores: Record<string, (number | null)[]>): { state: MatchState; label: string } | null {
  if (view.sides && view.sides.length === 2) return liveTeamMatch(view, view.sides as [MatchSide, MatchSide], scores);
  if (view.players.length !== 2) return null;
  const [a, b] = view.players as [MatchInput['players'][number], MatchInput['players'][number]];
  const [aStrokes, bStrokes] = matchStrokes(a.playingHandicap, b.playingHandicap, view.matchStrokes);
  const order = playOrder(view.holes, view.startHole);
  const extras = extraScored(view.holes, scores);
  const slots = [...order, ...Array.from({ length: extras }, (_, k) => view.holes.length + k)];
  const pick = (id: string) => slots.map((i) => scores[id]?.[i] ?? null);
  const state = matchStatus(
    order.map((i) => view.holes[i]!),
    pick(a.id),
    pick(b.id),
    aStrokes,
    bStrokes,
    // Extra hole n is tee hole ((n - 1) % 18) + 1 whatever the start hole (as the server stores it).
    { allowExtraHoles: !view.allowHalve, extraHoles: Array.from({ length: extras }, (_, k) => holeAt(view.holes, view.holes.length + k)) },
  );
  return { state, label: matchLabel(state, a.name, b.name) };
}

/**
 * Team best-ball match: on each hole every player's net (four-ball strokes across all the card's
 * players: full or off the low) is worked out, and each side's best net counts. A hole counts once
 * every player on the card has a score. Same playing order and extra holes as a two-player match.
 */
function liveTeamMatch(view: MatchInput, sides: [MatchSide, MatchSide], scores: Record<string, (number | null)[]>): { state: MatchState; label: string } {
  if (oneBall(sides)) {
    // One ball per team: the teams' scores, team handicaps (full or off the low between the two teams).
    const [aStrokes, bStrokes] = matchStrokes(sides[0].teamHandicap!, sides[1].teamHandicap!, view.matchStrokes);
    const order1 = playOrder(view.holes, view.startHole);
    const extras1 = extraScored(view.holes, scores);
    const slots1 = [...order1, ...Array.from({ length: extras1 }, (_, k) => view.holes.length + k)];
    const pick = (side: MatchSide) => slots1.map((i) => scores[teamScorer(side)]?.[i] ?? null);
    const state1 = matchStatus(order1.map((i) => view.holes[i]!), pick(sides[0]), pick(sides[1]), aStrokes, bStrokes, {
      allowExtraHoles: !view.allowHalve,
      extraHoles: Array.from({ length: extras1 }, (_, k) => holeAt(view.holes, view.holes.length + k)),
    });
    return { state: state1, label: matchLabel(state1, sides[0].name, sides[1].name) };
  }
  const strokes = fourBallStrokes(view.players.map((p) => p.playingHandicap), view.matchStrokes);
  const strokesOf = new Map(view.players.map((p, i) => [p.id, strokes[i]!]));
  const order = playOrder(view.holes, view.startHole);
  const extras = extraScored(view.holes, scores);
  const slots = [...order, ...Array.from({ length: extras }, (_, k) => view.holes.length + k)];
  const everyone = sides.flatMap((s) => s.playerIds);
  const best = (side: MatchSide) =>
    slots.map((slot) => {
      const hole = holeAt(view.holes, slot);
      if (everyone.some((id) => scores[id]?.[slot] == null)) return null;
      return Math.min(...side.playerIds.map((id) => scores[id]![slot]! - strokesOnHole(strokesOf.get(id) ?? 0, hole.strokeIndex, view.holes.length)));
    });
  const state = matchStatus(
    order.map((i) => view.holes[i]!),
    best(sides[0]),
    best(sides[1]),
    0,
    0,
    { allowExtraHoles: !view.allowHalve, extraHoles: Array.from({ length: extras }, (_, k) => holeAt(view.holes, view.holes.length + k)) },
  );
  return { state, label: matchLabel(state, sides[0].name, sides[1].name) };
}

/** After 18 all square (and every extra so far halved): the next extra hole number to offer, else null. */
export function nextExtraHole(view: MatchInput & { kind: 'stroke' | 'match' }, scores: Record<string, (number | null)[]>, shown: number): number | null {
  if (view.kind !== 'match' || view.allowHalve) return null;
  const m = liveMatch(view, scores);
  if (!m || m.state.finished) return null;
  const extras = Math.max(shown, extraScored(view.holes, scores));
  if (m.state.thru !== view.holes.length + extras || extras >= 18) return null;
  return 19 + extras;
}

type RowPlayer = { id: string; name: string; playingHandicap: number; withdrawn?: boolean };

/**
 * The rows a scorecard enters scores on: every player, or for a one-ball team match (scramble,
 * alternate shot) one row per team, held by the team's first player, named for the team and
 * playing off the team handicap. `members` lists the team's players' names.
 */
export function scoreRows<P extends RowPlayer>(view: { players: P[]; sides?: MatchSide[] | null }): (P & { members?: string[] })[] {
  if (!oneBall(view.sides)) return view.players;
  const nameOf = new Map(view.players.map((p) => [p.id, p.name]));
  return view.sides!.flatMap((s) => {
    const p = view.players.find((x) => x.id === teamScorer(s));
    if (!p) return [];
    return [{ ...p, name: s.name, playingHandicap: s.teamHandicap!, withdrawn: false, members: s.playerIds.map((id) => nameOf.get(id) ?? 'Player') }];
  });
}

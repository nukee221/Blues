import { netScore, strokesOnHole } from './handicap';
import type { PlayerCard } from './strokePlay';
import type { TeeInfo } from './types';

/**
 * A round-robin within a flight in slots (circle method): each slot is a list of pairs, and every team plays every other
 * team once across the slots. With an odd number of teams one team sits out each slot (no pair for it).
 */
export function roundRobinSlots(teamIds: string[]): [string, string][][] {
  const ids: (string | null)[] = [...teamIds];
  if (ids.length < 2) return [];
  if (ids.length % 2) ids.push(null);
  const n = ids.length;
  const slots: [string, string][][] = [];
  const rot = ids.slice(1);
  for (let s = 0; s < n - 1; s++) {
    const line = [ids[0]!, ...rot];
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = line[i];
      const b = line[n - 1 - i];
      if (a && b) pairs.push([a, b]);
    }
    slots.push(pairs);
    rot.unshift(rot.pop()!);
  }
  return slots;
}

/** The holes of match segment `segment` (0-based) for matches of `length` holes on this tee; [] if it does not fit. */
export function segmentHoles(tee: TeeInfo, length: number, segment: number): number[] {
  const nums = tee.holes.map((h) => h.number).sort((a, b) => a - b);
  const out = nums.slice(segment * length, (segment + 1) * length);
  return out.length === length ? out : [];
}

export type FourBallMatch = {
  /** Holes team A is up (negative: team B is up). */
  up: number;
  /** Holes decided so far. */
  played: number;
  /** Holes still to play. */
  left: number;
  /** Once every hole is in (or the round is final): +1 team A won, -1 team B, 0 halved. Else null, also when no hole was played. */
  result: 1 | -1 | 0 | null;
};

/**
 * A four-ball match over some holes: each team's better net score wins the hole (net: each player's playing
 * handicap, strokes by stroke index). Until the round is final a hole waits until all four players have a score
 * (a player who picked up may be left blank once final: the partner's score counts). Holes are taken in order and
 * scoring stops at the first that is not in yet.
 */
export function fourBallMatch(teamA: PlayerCard[], teamB: PlayerCard[], tee: TeeInfo, holes: number[], mode: 'gross' | 'net', final: boolean): FourBallMatch {
  const n = tee.holes.length;
  const si = new Map(tee.holes.map((h) => [h.number, h.strokeIndex]));
  const best = (team: PlayerCard[], hole: number): { score: number | null; missing: boolean } => {
    let low: number | null = null;
    let missing = false;
    for (const c of team) {
      const g = c.gross[hole - 1];
      if (g === null || g === undefined) {
        missing = true;
        continue;
      }
      const s = mode === 'net' ? netScore(g, strokesOnHole(c.playing, si.get(hole) ?? 18, n)) : g;
      if (low === null || s < low) low = s;
    }
    return { score: low, missing };
  };
  let up = 0;
  let played = 0;
  for (const h of holes) {
    const a = best(teamA, h);
    const b = best(teamB, h);
    if (!final && (a.missing || b.missing)) break;
    if (a.score === null || b.score === null) {
      if (!final) break;
      if (a.score === null && b.score === null) continue;
      up += a.score === null ? -1 : 1;
      played++;
      continue;
    }
    up += a.score < b.score ? 1 : a.score > b.score ? -1 : 0;
    played++;
  }
  const left = final ? 0 : holes.length - played;
  return { up, played, left, result: left === 0 && played > 0 ? ((Math.sign(up) as 1 | -1 | 0) || 0) : null };
}

export type FlightRow = { teamId: string; points: number; won: number; halved: number; lost: number; margin: number; played: number };

/** A flight's table: 1 point a win, ½ a halve; ties on points broken by holes up across matches. */
export function flightTable(teamIds: string[], results: { a: string; b: string; result: 1 | -1 | 0 | null; up: number }[]): FlightRow[] {
  const rows = new Map(teamIds.map((t) => [t, { teamId: t, points: 0, won: 0, halved: 0, lost: 0, margin: 0, played: 0 }]));
  for (const m of results) {
    if (m.result === null) continue;
    const a = rows.get(m.a);
    const b = rows.get(m.b);
    if (!a || !b) continue;
    a.played++;
    b.played++;
    a.margin += m.up;
    b.margin -= m.up;
    if (m.result === 0) {
      a.points += 0.5;
      b.points += 0.5;
      a.halved++;
      b.halved++;
    } else {
      const [w, l] = m.result > 0 ? [a, b] : [b, a];
      w.points += 1;
      w.won++;
      l.lost++;
    }
  }
  return [...rows.values()].sort((x, y) => y.points - x.points || y.margin - x.margin);
}

/**
 * A one-ball match (scramble, alternate shot): each team has one score per hole, played off its team handicap;
 * the higher team gets the difference, by stroke index. Until the round is final a hole waits for both teams'
 * scores; scoring stops at the first hole not in yet.
 */
export function oneBallMatch(
  a: { gross: (number | null)[]; handicap: number },
  b: { gross: (number | null)[]; handicap: number },
  tee: TeeInfo,
  holes: number[],
  mode: 'gross' | 'net',
  final: boolean,
): FourBallMatch {
  const n = tee.holes.length;
  const si = new Map(tee.holes.map((h) => [h.number, h.strokeIndex]));
  const diff = mode === 'net' ? Math.abs(a.handicap - b.handicap) : 0;
  const aGets = a.handicap > b.handicap;
  let up = 0;
  let played = 0;
  for (const h of holes) {
    let ga = a.gross[h - 1] ?? null;
    let gb = b.gross[h - 1] ?? null;
    if (ga === null || gb === null) {
      if (!final) break;
      if (ga === null && gb === null) continue;
      up += ga === null ? -1 : 1;
      played++;
      continue;
    }
    const s = diff ? strokesOnHole(diff, si.get(h) ?? 18, n) : 0;
    if (aGets) ga -= s;
    else gb -= s;
    up += ga < gb ? 1 : ga > gb ? -1 : 0;
    played++;
  }
  const left = final ? 0 : holes.length - played;
  return { up, played, left, result: left === 0 && played > 0 ? ((Math.sign(up) as 1 | -1 | 0) || 0) : null };
}

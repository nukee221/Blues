import { netScore, strokesOnHole } from './handicap';
import type { TeeInfo } from './types';
import type { PlayerCard } from './strokePlay';

/** Points for each result relative to par (net or gross, the event's mode). Editable per event. */
export type StablefordTable = {
  albatross: number; // 3 under or better
  eagle: number;
  birdie: number;
  par: number;
  bogey: number;
  double: number;
  /** Triple bogey or worse. */
  worse: number;
};

/** The tour's table (from the 2026 shamble): 8 / 6 / 4 / 2 / 1 / 0, and 0 for anything worse. */
export const DEFAULT_STABLEFORD: StablefordTable = { albatross: 8, eagle: 6, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 };

/** Points for a hole played `diff` strokes from par (−1 = birdie). */
export function stablefordPoints(diff: number, t: StablefordTable): number {
  if (diff <= -3) return t.albatross;
  if (diff === -2) return t.eagle;
  if (diff === -1) return t.birdie;
  if (diff === 0) return t.par;
  if (diff === 1) return t.bogey;
  if (diff === 2) return t.double;
  return t.worse;
}

export type StablefordRow = {
  playerId: string;
  thru: number;
  points: number;
  /** Points per hole (index = hole − 1); null where not played. */
  holePoints: (number | null)[];
  gross: number;
  position: number;
  tied: boolean;
};

/** A round's Stableford standings: most points first, equal points tied, not started last. */
export function stablefordLeaderboard(cards: PlayerCard[], tee: TeeInfo, mode: 'gross' | 'net', table: StablefordTable): StablefordRow[] {
  const rows = cards.map((c) => {
    let thru = 0;
    let points = 0;
    let gross = 0;
    const holePoints: (number | null)[] = Array(18).fill(null);
    for (const hole of tee.holes) {
      const g = c.gross[hole.number - 1];
      if (g === null || g === undefined) continue;
      const score = mode === 'net' ? netScore(g, strokesOnHole(c.playing, hole.strokeIndex, tee.holes.length)) : g;
      const p = stablefordPoints(score - hole.par, table);
      holePoints[hole.number - 1] = p;
      points += p;
      gross += g;
      thru += 1;
    }
    return { playerId: c.playerId, thru, points, holePoints, gross, position: 0, tied: false };
  });
  const started = rows.filter((r) => r.thru > 0).sort((a, b) => b.points - a.points);
  started.forEach((r, i) => {
    const prev = started[i - 1];
    if (prev && prev.points === r.points) {
      r.position = prev.position;
      r.tied = prev.tied = true;
    } else r.position = i + 1;
  });
  const rest = rows.filter((r) => r.thru === 0);
  rest.forEach((r) => (r.position = started.length + 1));
  return [...started, ...rest];
}

/** Quota points (the design doc's default): bogey 1, par 2, birdie 4, eagle 8; albatross 16; double or worse 0. */
export const DEFAULT_QUOTA: StablefordTable = { albatross: 16, eagle: 8, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 };

/** A player's quota for 18 holes: 36 minus their playing handicap. */
export function quotaFor(playing: number): number {
  return 36 - playing;
}

export type QuotaRow = {
  playerId: string;
  thru: number;
  /** Points earned (gross scores). */
  points: number;
  quota: number;
  /** points − quota: + means beating the quota. */
  result: number;
  holePoints: (number | null)[];
  gross: number;
  position: number;
  tied: boolean;
};

/**
 * Quota standings: points from gross scores, minus each player's quota (36 − playing handicap).
 * Best result first, equal results tied, not started last.
 */
export function quotaLeaderboard(cards: PlayerCard[], tee: TeeInfo, table: StablefordTable): QuotaRow[] {
  const playing = new Map(cards.map((c) => [c.playerId, c.playing]));
  const base = stablefordLeaderboard(cards, tee, 'gross', table);
  const rows: QuotaRow[] = base.map((r) => {
    const quota = quotaFor(playing.get(r.playerId) ?? 0);
    return { ...r, quota, result: r.points - quota, position: 0, tied: false };
  });
  const started = rows.filter((r) => r.thru > 0).sort((a, b) => b.result - a.result);
  started.forEach((r, i) => {
    const prev = started[i - 1];
    if (prev && prev.result === r.result) {
      r.position = prev.position;
      r.tied = prev.tied = true;
    } else r.position = i + 1;
  });
  const rest = rows.filter((r) => r.thru === 0);
  rest.forEach((r) => (r.position = started.length + 1));
  return [...started, ...rest];
}

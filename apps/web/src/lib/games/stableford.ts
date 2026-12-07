/** Stableford (Batch 7 step 4): points for each hole's score against par; standard points unless the group changes them. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';

export const STABLEFORD_ROWS = [
  { key: 'albatross', label: 'Albatross or better', diff: -3 },
  { key: 'eagle', label: 'Eagle', diff: -2 },
  { key: 'birdie', label: 'Birdie', diff: -1 },
  { key: 'par', label: 'Par', diff: 0 },
  { key: 'bogey', label: 'Bogey', diff: 1 },
  { key: 'double', label: 'Double bogey', diff: 2 },
  { key: 'worse', label: 'Triple or worse', diff: 3 },
] as const;
export type StablefordKey = (typeof STABLEFORD_ROWS)[number]['key'];
export type StablefordPoints = Record<StablefordKey, number>;
export const STANDARD_STABLEFORD: StablefordPoints = { albatross: 5, eagle: 4, birdie: 3, par: 2, bogey: 1, double: 0, worse: 0 };

export type StablefordSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  points: StablefordPoints;
  /** Which one settles up; both are always shown. */
  counts: 'net' | 'gross';
  /** Strokes per round player (course handicap unless the group changed it; guests start at 0). */
  strokes: Record<string, number>;
};

export const isStandard = (p: StablefordPoints) => STABLEFORD_ROWS.every((r) => p[r.key] === STANDARD_STABLEFORD[r.key]);

/** Points for a score `diff` strokes from par. */
export function stablefordPoints(diff: number, p: StablefordPoints): number {
  if (diff <= -3) return p.albatross;
  if (diff >= 3) return p.worse;
  return p[STABLEFORD_ROWS.find((r) => r.diff === diff)!.key];
}

export type StablefordLine = { id: string; gross: number; net: number; thru: number; holes: ({ gross: number; net: number } | null)[] };

/** Each player's points so far, gross and net. */
export function stablefordBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: StablefordSettings): StablefordLine[] {
  return players.map((pl) => {
    const hcp = s.strokes[pl.id] ?? 0;
    let gross = 0;
    let net = 0;
    let thru = 0;
    const per = holes.map((h, i) => {
      const g = scores[pl.id]?.[i];
      if (g == null) return null;
      const st = hcp ? strokesOn(hcp, rankIn(holes, h.strokeIndex), holes.length) : 0;
      const x = { gross: stablefordPoints(g - h.par, s.points), net: stablefordPoints(g - st - h.par, s.points) };
      gross += x.gross;
      net += x.net;
      thru++;
      return x;
    });
    return { id: pl.id, gross, net, thru, holes: per };
  });
}

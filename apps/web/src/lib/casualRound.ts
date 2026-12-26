/** Everyday rounds: pure helpers (tested). */
import { roundHalfUp, type HoleInfo } from '@hgt/scoring';

/** The holes in the order played: all 18 (from 10: 10 to 18, then 1 to 9), front 9 or back 9; a 9-hole tee plays its 9. */
export function roundHoles(holes: HoleInfo[], count: 9 | 18, startHole: 1 | 10): HoleInfo[] {
  const sorted = [...holes].sort((a, b) => a.number - b.number);
  if (sorted.length <= 9) return sorted;
  if (count === 18) return startHole === 10 ? [...sorted.filter((h) => h.number >= 10), ...sorted.filter((h) => h.number < 10)] : sorted;
  return startHole === 10 ? sorted.filter((h) => h.number >= 10) : sorted.filter((h) => h.number <= 9);
}

export type RatedTee = { rating: number; slope: number; par: number; holeCount: number };

/**
 * A 9-hole-only course as an 18-hole tee (so the 9-hole rules apply). Its rating is a 9-hole one (about its par) unless it
 * is clearly an 18-hole number (over 1.5 × par), then kept; par doubles.
 */
export function as18<T extends RatedTee>(t: T): T {
  if (t.holeCount > 9) return t;
  const nineRating = t.rating <= t.par * 1.5;
  return { ...t, rating: nineRating ? t.rating * 2 : t.rating, par: t.par * 2, holeCount: 18 };
}

/**
 * Course handicap locked in at the start: WHS index × slope / 113 + (rating − par), rounded (an exact half goes up); half
 * (rounded) for 9 holes. A course with only 9 holes has a 9-hole rating and par of its own, so those are not halved (USGA
 * Rule 6.1b, with half the index to a tenth). Null without an index (guests). `round`: see adjustedGross.
 */
export function casualCourseHandicap(index: number | null, tee: RatedTee, count: 9 | 18, round = roundHalfUp): number | null {
  if (index === null || !Number.isFinite(index)) return null;
  if (tee.holeCount <= 9) {
    const t = as18(tee);
    return round(((roundHalfUp(index * 5) / 10) * t.slope) / 113 + (t.rating - t.par) / 2) || 0;
  }
  const full = (index * tee.slope) / 113 + (tee.rating - tee.par);
  return round(count === 9 ? full / 2 : full) || 0;
}

/**
 * Course handicap for a player on another tee than the group's (WHS mixed tees): their own tee's course handicap plus
 * the difference in par over the holes played, so everyone's net score is against the same par.
 */
export function mixedTeeHandicap(index: number | null, own: RatedTee, ownPar: number, groupPar: number, count: 9 | 18): number | null {
  const ch = casualCourseHandicap(index, own, count);
  if (ch === null) return null;
  const v = ch + (ownPar - groupPar);
  return v === 0 ? 0 : v;
}

/** A hole's difficulty among the holes played (1 = hardest): its stroke index for 18, its order by stroke index for 9. */
export function rankIn(holes: HoleInfo[], strokeIndex: number): number {
  return 1 + holes.filter((h) => h.strokeIndex < strokeIndex).length;
}

/** Strokes received on a hole of difficulty `rank` (1..holesPlayed) from a course handicap. */
export function strokesOn(handicap: number, rank: number, holesPlayed: number): number {
  const base = Math.trunc(handicap / holesPlayed);
  const r = handicap - base * holesPlayed;
  let s = base;
  if (r > 0 && rank <= r) s += 1;
  if (r < 0 && rank > holesPlayed + r) s -= 1;
  return s;
}

export function totals(holes: HoleInfo[], scores: (number | null)[], handicap: number | null) {
  let gross = 0, par = 0, n = 0, net = 0;
  holes.forEach((h, i) => {
    const g = scores[i];
    if (g == null) return;
    gross += g;
    par += h.par;
    n++;
    net += g - (handicap === null ? 0 : strokesOn(handicap, rankIn(holes, h.strokeIndex), holes.length));
  });
  return { gross, toPar: gross - par, net, netToPar: net - par, thru: n };
}

/** Front 9 (Out, holes 1–9) and back 9 (In, holes 10–18) gross, for the scorecard; null for a nine with no scores yet. */
export function nines(holes: HoleInfo[], scores: (number | null)[]): { out: number | null; in: number | null } {
  let out: number | null = null, back: number | null = null;
  holes.forEach((h, i) => {
    const g = scores[i];
    if (g == null) return;
    if (h.number <= 9) out = (out ?? 0) + g;
    else back = (back ?? 0) + g;
  });
  return { out, in: back };
}

export const toParText = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);

/**
 * Which hole the everyday card opens on (Terry, Dec 2026: it kept going back a hole). The hole this phone was last on
 * if it is in the round; otherwise the first hole someone still needs a score on, counting scores waiting on this phone.
 */
export function openingHole(holes: { number: number }[], grid: Record<string, (number | null)[]>, playerIds: string[], lastHole: number | null): number {
  if (lastHole != null) {
    const i = holes.findIndex((h) => h.number === lastHole);
    if (i >= 0) return i;
  }
  const i = holes.findIndex((_, k) => playerIds.some((p) => grid[p]?.[k] == null));
  return i < 0 ? 0 : i;
}

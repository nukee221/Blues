/** Everyday rounds: pure helpers (tested). */
import type { HoleInfo } from '@hgt/scoring';

/** The holes played, in order: all 18, front 9 or back 9 (of an 18-hole tee); a 9-hole tee plays its 9. */
export function roundHoles(holes: HoleInfo[], count: 9 | 18, startHole: 1 | 10): HoleInfo[] {
  const sorted = [...holes].sort((a, b) => a.number - b.number);
  if (count === 18 || sorted.length <= 9) return sorted;
  return startHole === 10 ? sorted.filter((h) => h.number >= 10) : sorted.filter((h) => h.number <= 9);
}

/**
 * Course handicap locked in at the start: WHS index × slope / 113 + (rating − par), rounded; half (rounded) for 9 holes.
 * Null without an index (guests).
 */
export function casualCourseHandicap(index: number | null, tee: { rating: number; slope: number; par: number }, count: 9 | 18): number | null {
  if (index === null || !Number.isFinite(index)) return null;
  const full = (index * tee.slope) / 113 + (tee.rating - tee.par);
  const v = Math.round(count === 9 ? full / 2 : full);
  return v === 0 ? 0 : v;
}

/**
 * Course handicap for a player on another tee than the group's (WHS mixed tees): their own tee's course handicap plus
 * the difference in par over the holes played, so everyone's net score is against the same par.
 */
export function mixedTeeHandicap(index: number | null, own: { rating: number; slope: number; par: number }, ownPar: number, groupPar: number, count: 9 | 18): number | null {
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

/**
 * League handicap (Batch 6 step 4) for players without GHIN: World Handicap System math over tour and everyday
 * rounds. Pure and tested. Never called a "Handicap Index" (only the USGA licenses that name).
 *
 * - Each round's adjusted gross caps every hole at net double bogey (par + 2 + strokes received from the course
 *   handicap at the time); before a player has a league handicap the cap is par + 5.
 * - Score differential = (adjusted gross − rating) × 113 / slope, to one decimal.
 * - 9 holes: rating is half the 18-hole rating. With a league handicap at the time, the 18-hole differential is the
 *   9-hole one plus the expected 9-hole differential (0.52 × handicap + 1.2); before one, two 9-hole rounds in a row
 *   are added together.
 * - League handicap = average of the best differentials of the last 20 (WHS table for fewer than 20), needs 3.
 * - A round on an unrated tee (the 72.0/113 placeholder some imports left) is not counted: it is listed as skipped.
 * - A 9-hole-only course counts as 9 holes (with the 9-hole rule), never as a full 18-hole score.
 * Not done: soft/hard caps, exceptional-score reductions, playing conditions (PCC).
 */
import type { HoleInfo } from '@hgt/scoring';
import { casualCourseHandicap, rankIn, strokesOn } from '@/lib/casualRound';

export const MIN_ROUNDS = 3;

export type HcpRound = {
  key: string;
  date: string; // YYYY-MM-DD
  order: number; // tie-break within a day (ms)
  label: string; // "Goose Pond · everyday"
  practice?: boolean; // everyday practice round (0077): stats only
  holes: HoleInfo[]; // the holes played (9 or 18), in order
  gross: number[]; // one per hole played
  tee: { rating: number; slope: number; par: number; holeCount: number; name?: string; unrated?: boolean }; // the tee's own rating and par
};

/** What the line shows: the score, its adjusted score and the tee's rating and slope (as used: 18-hole). */
export type DiffDetail = { gross: number; adjusted: number; tee: string };
export type Differential = { keys: string[]; date: string; label: string; value: number; nine: boolean; used: boolean; detail?: DiffDetail[] };
export type Skipped = { key: string; date: string; label: string; tee: string; reason: string };
export type LeagueHandicap = { value: number | null; differentials: Differential[]; counted: number; usedCount: number; skipped?: Skipped[] };

/** 72.0 / 113: the placeholder an early import put on tees with no real rating (the GolfCore screen flags it too). */
export const isPlaceholderRating = (t: { rating: number; slope: number }) => Number(t.rating) === 72 && t.slope === 113;

const teeText = (t: HcpRound['tee']) => `${t.name ? `${t.name} ` : ''}${t.rating.toFixed(1)}/${t.slope}`;

/**
 * A 9-hole-only course as an 18-hole tee (so the 9-hole rules apply). Its rating is a 9-hole one (about its par) unless it
 * is clearly an 18-hole number (over 1.5 × par), then kept; par doubles.
 */
export function as18(t: HcpRound['tee']): HcpRound['tee'] {
  if (t.holeCount > 9) return t;
  const nineRating = t.rating <= t.par * 1.5;
  return { ...t, rating: nineRating ? t.rating * 2 : t.rating, par: t.par * 2, holeCount: 18 };
}

const tenth = (x: number) => {
  const v = Math.round(x * 10) / 10;
  return v === 0 ? 0 : v;
};

/** WHS: how many of the lowest differentials to average, and the adjustment, for n (3..20) differentials. */
export function bestOf(n: number): { count: number; adjust: number } | null {
  if (n < MIN_ROUNDS) return null;
  if (n === 3) return { count: 1, adjust: -2 };
  if (n === 4) return { count: 1, adjust: -1 };
  if (n === 5) return { count: 1, adjust: 0 };
  if (n === 6) return { count: 2, adjust: -1 };
  if (n <= 8) return { count: 2, adjust: 0 };
  if (n <= 11) return { count: 3, adjust: 0 };
  if (n <= 14) return { count: 4, adjust: 0 };
  if (n <= 16) return { count: 5, adjust: 0 };
  if (n <= 18) return { count: 6, adjust: 0 };
  if (n === 19) return { count: 7, adjust: 0 };
  return { count: 8, adjust: 0 };
}

/** The handicap from differentials (oldest first); marks the ones used among the last 20. */
function fromDiffs(diffs: Differential[]): number | null {
  const last = diffs.slice(-20);
  for (const d of diffs) d.used = false;
  const rule = bestOf(last.length);
  if (!rule) return null;
  const best = [...last].sort((a, b) => a.value - b.value).slice(0, rule.count);
  for (const d of best) d.used = true;
  const avg = best.reduce((a, d) => a + d.value, 0) / best.length + rule.adjust;
  return Math.min(54, tenth(avg));
}

/** Adjusted gross: each hole capped at net double bogey (par + 5 without a handicap yet). */
export function adjustedGross(r: HcpRound, handicap: number | null): number {
  const nine = r.holes.length <= 9 && r.tee.holeCount > 9;
  const ch = handicap === null ? null : casualCourseHandicap(handicap, r.tee, nine ? 9 : 18);
  return r.holes.reduce((sum, h, i) => {
    const cap = ch === null ? h.par + 5 : h.par + 2 + strokesOn(ch, rankIn(r.holes, h.strokeIndex), r.holes.length);
    return sum + Math.min(r.gross[i] ?? 0, cap);
  }, 0);
}

/** Expected 9-hole score differential from a handicap (WHS 9-hole rule). */
export const expectedNine = (handicap: number) => 0.52 * handicap + 1.2;

export function leagueHandicap(rounds: HcpRound[]): LeagueHandicap {
  const skipped: Skipped[] = [];
  const rated = rounds.filter((r) => {
    if (!r.tee.unrated) return true;
    skipped.push({ key: r.key, date: r.date, label: r.label, tee: teeText(r.tee), reason: 'the tee has no real course rating yet' });
    return false;
  });
  const sorted = rated.map((r) => ({ ...r, tee: as18(r.tee) })).sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const diffs: Differential[] = [];
  let current: number | null = null;
  let pending: { key: string; value: number; detail: DiffDetail } | null = null;
  for (const r of sorted) {
    const nine = r.holes.length <= 9 && r.tee.holeCount > 9;
    const rating = nine ? r.tee.rating / 2 : r.tee.rating;
    const adjusted = adjustedGross(r, current);
    const detail: DiffDetail = { gross: r.gross.reduce((a, g) => a + g, 0), adjusted, tee: teeText(r.tee) };
    const d = ((adjusted - rating) * 113) / r.tee.slope;
    if (!nine) diffs.push({ keys: [r.key], date: r.date, label: r.label, value: tenth(d), nine: false, used: false, detail: [detail] });
    else if (current !== null) diffs.push({ keys: [r.key], date: r.date, label: r.label, value: tenth(d + expectedNine(current)), nine: true, used: false, detail: [detail] });
    else if (pending) {
      diffs.push({ keys: [pending.key, r.key], date: r.date, label: `${r.label} + earlier 9`, value: tenth(pending.value + d), nine: true, used: false, detail: [pending.detail, detail] });
      pending = null;
    } else pending = { key: r.key, value: d, detail };
    current = fromDiffs(diffs);
  }
  const value = fromDiffs(diffs);
  const last = diffs.slice(-20).reverse();
  return { value, differentials: last, counted: diffs.length, usedCount: last.filter((d) => d.used).length, skipped };
}

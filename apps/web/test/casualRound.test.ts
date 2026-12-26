import { describe, expect, it } from 'vitest';
import { casualCourseHandicap, openingHole, mixedTeeHandicap, nines, rankIn, roundHoles, strokesOn, toParText, totals } from '@/lib/casualRound';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: ((i * 7) % 18) + 1 }));

describe('everyday rounds', () => {
  it('picks the holes played', () => {
    expect(roundHoles(holes, 18, 1)).toHaveLength(18);
    expect(roundHoles(holes, 9, 1).map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(roundHoles(holes, 9, 10)[0]!.number).toBe(10);
  });
  it('18 holes off the 10th tee are in the order played: 10 to 18, then 1 to 9', () => {
    expect(roundHoles(holes, 18, 10).map((h) => h.number)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(openingHole(roundHoles(holes, 18, 10), {}, ['a'], null)).toBe(0); // the card opens on hole 10
  });
  it('a 9-hole tee plays its 9 whichever start is sent', () => {
    expect(roundHoles(holes.slice(0, 9), 18, 10).map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it('course handicap from index, half for 9', () => {
    expect(casualCourseHandicap(12.1, { rating: 70.1, slope: 125, par: 72, holeCount: 18 }, 18)).toBe(11);
    expect(casualCourseHandicap(12.1, { rating: 70.1, slope: 125, par: 72, holeCount: 18 }, 9)).toBe(6);
    expect(casualCourseHandicap(null, { rating: 70, slope: 113, par: 72, holeCount: 18 }, 18)).toBeNull();
  });
  // USGA Rule 6.1b: half the index to a tenth × the 9-hole slope / 113 + (9-hole rating − 9-hole par).
  it.each([[2, -2], [10, 2], [18, 6], [30, 12]])('a course with only 9 holes: index %d gets %d', (index, want) => {
    expect(casualCourseHandicap(index, { rating: 33.5, slope: 110, par: 36, holeCount: 9 }, 9)).toBe(want);
  });
  it('a 9-hole course saved with an 18-hole rating gets the same strokes, not 18 more', () => {
    expect(casualCourseHandicap(18, { rating: 67, slope: 110, par: 36, holeCount: 9 }, 9)).toBe(6);
  });
  // USGA Rule 6.2a: nearest whole number, an exact half up. Decimals can land a hair under the half (12.499999999999996).
  it.each([
    [12.6, 113, 71.8, 12], [12.7, 113, 71.8, 13], [12.8, 113, 71.8, 13], // 12.4, 12.5, 12.6
    [11.2, 104, 67.1, 5], [11.3, 104, 67.1, 6], [11.4, 104, 67.1, 6], // 5.41, 5.5, 5.59
    [33.8, 133, 67.6, 35], [33.9, 133, 67.6, 36], // 35.38, 35.5
    [-4.9, 113, 67.3, -10], [-4.8, 113, 67.3, -9], [-4.7, 113, 67.3, -9], // plus handicaps: -9.6, -9.5, -9.4
  ])('index %d, slope %d, rating %d (par 72) gets %d', (index, slope, rating, want) => {
    expect(casualCourseHandicap(index, { rating, slope, par: 72, holeCount: 18 }, 18)).toBe(want);
  });
  it('an exact half goes up for 9 holes, on a course with only 9 holes, and from another tee', () => {
    expect(casualCourseHandicap(11.3, { rating: 68.6, slope: 104, par: 72, holeCount: 18 }, 9)).toBe(4); // 3.5
    expect(casualCourseHandicap(22.5, { rating: 30.9, slope: 56, par: 36, holeCount: 9 }, 9)).toBe(1); // 0.5
    expect(mixedTeeHandicap(10.9, { rating: 67.6, slope: 113, par: 71, holeCount: 18 }, 71, 72, 18)).toBe(7); // 7.5 is 8, less 1 for par
  });
  it('every index and rating matches whole-number math (slopes 104, 113, 125 and 133)', () => {
    const near = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d)); // nearest, a half up; no decimals
    let wrong = 0;
    for (const slope of [104, 113, 125, 133]) for (let i = -50; i <= 540; i++) for (let d = -50; d <= 50; d++) {
      const tee = { rating: (720 + d) / 10, slope, par: 72, holeCount: 18 };
      if (casualCourseHandicap(i / 10, tee, 18) !== near(i * slope + 113 * d, 1130)) wrong++;
      if (casualCourseHandicap(i / 10, tee, 9) !== near(i * slope + 113 * d, 2260)) wrong++;
    }
    expect(wrong).toBe(0);
  });
  it('strokes by stroke index, plus handicaps give back', () => {
    expect(strokesOn(18, 5, 18)).toBe(1);
    expect(strokesOn(3, 3, 18)).toBe(1);
    expect(strokesOn(3, 4, 18)).toBe(0);
    expect(strokesOn(-1, 18, 18)).toBe(-1);
  });
  it('9 holes: strokes go to the hardest of the nine played', () => {
    const front = roundHoles(holes, 9, 1);
    const sis = front.map((h) => h.strokeIndex).sort((a, b) => a - b);
    expect(rankIn(front, sis[0]!)).toBe(1);
    expect(rankIn(front, sis[8]!)).toBe(9);
    // 8 strokes over nine holes: 8, not 9
    expect(totals(front, front.map((h) => h.par), 8).net).toBe(front.reduce((a, h) => a + h.par, 0) - 8);
  });
  it('front 9 (Out) and back 9 (In)', () => {
    expect(nines(holes, holes.map((h) => (h.number <= 9 ? 5 : 4)))).toEqual({ out: 45, in: 36 });
    expect(nines(holes, [5, 4, null])).toEqual({ out: 9, in: null });
    expect(nines(roundHoles(holes, 9, 10), [4, 4])).toEqual({ out: null, in: 8 });
  });
  it('totals', () => {
    const t = totals(holes, [5, 4, null], 18);
    expect(t).toEqual({ gross: 9, toPar: 1, net: 7, netToPar: -1, thru: 2 });
    expect(toParText(0)).toBe('E');
    expect(toParText(3)).toBe('+3');
  });
});

describe('mixed tees (0090)', () => {
  it('own tee course handicap plus the difference in par', () => {
    // 10.0 index, White 69.0/120 par 72 vs the group's par 72: 10.6 - 3 = 7.6 → 8.
    expect(mixedTeeHandicap(10, { rating: 69, slope: 120, par: 72, holeCount: 18 }, 72, 72, 18)).toBe(8);
    // Women's Red par 74 against a par-72 group: 2 more strokes.
    expect(mixedTeeHandicap(10, { rating: 72, slope: 125, par: 74, holeCount: 18 }, 74, 72, 18)).toBe(11 - 2 + 2);
    expect(mixedTeeHandicap(null, { rating: 72, slope: 125, par: 74, holeCount: 18 }, 74, 72, 18)).toBeNull();
  });
});

describe('openingHole (Terry: the card kept going back a hole)', () => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ number: i + 10 }));
  const grid = { a: [4, 5, 3, null, null, null, null, null, null], b: [4, 4, null, null, null, null, null, null, null] };
  it('goes back to the hole this phone was on', () => {
    expect(openingHole(nine, grid, ['a', 'b'], 15)).toBe(5);
    expect(openingHole(nine, grid, ['a', 'b'], 10)).toBe(0);
  });
  it('otherwise the first hole someone still needs, counting scores waiting on the phone', () => {
    expect(openingHole(nine, grid, ['a', 'b'], null)).toBe(2);
    expect(openingHole(nine, grid, ['a', 'b'], 3)).toBe(2); // hole 3 is not in this back-nine round
    expect(openingHole(nine, { a: Array(9).fill(4) }, ['a'], null)).toBe(0);
  });
});

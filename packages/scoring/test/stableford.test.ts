import { describe, expect, it } from 'vitest';
import { DEFAULT_QUOTA, DEFAULT_STABLEFORD, quotaFor, quotaLeaderboard, stablefordLeaderboard, stablefordPoints } from '../src/stableford';
import type { TeeInfo } from '../src/types';

const tee: TeeInfo = {
  rating: 72, slope: 113, par: 72,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
};
const card = (playerId: string, playing: number, gross: (number | null)[]) => ({ playerId, playing, gross: [...gross, ...Array(18 - gross.length).fill(null)] });

describe('stableford points', () => {
  it("the tour's table: albatross 8, eagle 6, birdie 4, par 2, bogey 1, double or worse 0", () => {
    expect([-3, -2, -1, 0, 1, 2, 3, 6].map((d) => stablefordPoints(d, DEFAULT_STABLEFORD))).toEqual([8, 6, 4, 2, 1, 0, 0, 0]);
    expect(stablefordPoints(-4, DEFAULT_STABLEFORD)).toBe(8); // a condor counts as an albatross
  });
  it('a custom table per event', () => {
    const t = { ...DEFAULT_STABLEFORD, birdie: 3, double: -1, worse: -3 };
    expect([-1, 2, 4].map((d) => stablefordPoints(d, t))).toEqual([3, -1, -3]);
  });
});

describe('stableford leaderboard', () => {
  it('points from net scores; most points first; ties shared', () => {
    // a: scratch, pars 4,4,3 -> 2+2+4 = 8. b: 18 hcp (1 stroke a hole), 5,5,5 -> net 4,4,4 -> 6. c: same as a -> 8
    const rows = stablefordLeaderboard([card('a', 0, [4, 4, 3]), card('b', 18, [5, 5, 5]), card('c', 0, [3, 4, 4])], tee, 'net', DEFAULT_STABLEFORD);
    expect(rows.map((r) => [r.playerId, r.points, r.thru, r.position, r.tied])).toEqual([
      ['a', 8, 3, 1, true],
      ['c', 8, 3, 1, true],
      ['b', 6, 3, 3, false],
    ]);
    expect(rows.find((r) => r.playerId === 'b')!.holePoints.slice(0, 3)).toEqual([2, 2, 2]);
  });
  it('gross mode ignores strokes; not started goes last', () => {
    const rows = stablefordLeaderboard([card('b', 18, [5]), card('z', 0, [])], tee, 'gross', DEFAULT_STABLEFORD);
    expect(rows.map((r) => [r.playerId, r.points, r.thru])).toEqual([['b', 1, 1], ['z', 0, 0]]);
  });
});

describe('quota', () => {
  it('default table: bogey 1, par 2, birdie 4, eagle 8; quota = 36 − playing handicap', () => {
    expect([1, 0, -1, -2, 2].map((d) => stablefordPoints(d, DEFAULT_QUOTA))).toEqual([1, 2, 4, 8, 0]);
    expect(quotaFor(10)).toBe(26);
    expect(quotaFor(-2)).toBe(38);
  });
  it('points on gross scores; ranked by points minus quota, best first', () => {
    // a: scratch, all pars = 36 pts, quota 36 -> 0. b: hcp 18, all bogeys = 18 pts, quota 18 -> 0. c: hcp 10, all pars = 36, quota 26 -> +10
    const pars = Array(18).fill(4);
    const rows = quotaLeaderboard(
      [card('a', 0, pars), card('b', 18, pars.map((p) => p + 1)), card('c', 10, pars)],
      tee,
      DEFAULT_QUOTA,
    );
    expect(rows.map((r) => [r.playerId, r.points, r.quota, r.result, r.position, r.tied])).toEqual([
      ['c', 36, 26, 10, 1, false],
      ['a', 36, 36, 0, 2, true],
      ['b', 18, 18, 0, 2, true],
    ]);
  });
});

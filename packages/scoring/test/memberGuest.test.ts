import { describe, expect, it } from 'vitest';
import { flightTable, fourBallMatch, oneBallMatch, roundRobinSlots as roundRobin, segmentHoles } from '../src/memberGuest';
import type { TeeInfo } from '../src/types';

const tee: TeeInfo = {
  rating: 72, slope: 113, par: 72,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
};
const pars = (over: Record<number, number | null> = {}) => Array.from({ length: 18 }, (_, i) => (i + 1 in over ? (over[i + 1] ?? null) : 4));
const card = (playerId: string, gross: (number | null)[], playing = 0) => ({ playerId, playing, gross });

describe('roundRobin', () => {
  it('every team plays every other once', () => {
    for (const n of [2, 3, 4, 5, 6, 7]) {
      const ids = Array.from({ length: n }, (_, i) => `t${i}`);
      const slots = roundRobin(ids);
      const seen = new Set<string>();
      for (const s of slots) {
        const inSlot = s.flat();
        expect(new Set(inSlot).size).toBe(inSlot.length);
        for (const [a, b] of s) seen.add([a, b].sort().join('-'));
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
      expect(slots).toHaveLength(n % 2 ? n : n - 1);
    }
  });
});

describe('segmentHoles', () => {
  it('splits 18 holes into matches', () => {
    expect(segmentHoles(tee, 9, 1)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(segmentHoles(tee, 6, 2)).toEqual([13, 14, 15, 16, 17, 18]);
    expect(segmentHoles(tee, 18, 1)).toEqual([]);
  });
});

describe('fourBallMatch', () => {
  it('better net ball wins the hole', () => {
    // A: p1 birdies 1; B: p4 gets a stroke on SI 1–2 and pars 2 (net 3).
    const A = [card('p1', pars({ 1: 3 })), card('p2', pars())];
    const B = [card('p3', pars()), card('p4', pars(), 2)];
    const m = fourBallMatch(A, B, tee, [1, 2, 3, 4, 5, 6, 7, 8, 9], 'net', false);
    // hole 1: A 3 vs B net 3 → halved; hole 2: A 4 vs B 3 → B
    expect(m).toEqual({ up: -1, played: 9, left: 0, result: -1 });
    expect(fourBallMatch(A, B, tee, [1, 2], 'gross', false).result).toBe(1);
  });

  it('waits for all four scores until final; then a partner’s score carries a blank', () => {
    const A = [card('p1', pars({ 3: null })), card('p2', pars({ 3: 3 }))];
    const B = [card('p3', pars()), card('p4', pars())];
    expect(fourBallMatch(A, B, tee, [1, 2, 3, 4], 'gross', false)).toMatchObject({ played: 2, left: 2, result: null });
    expect(fourBallMatch(A, B, tee, [1, 2, 3, 4], 'gross', true)).toMatchObject({ up: 1, result: 1 });
  });
});

describe('flightTable', () => {
  it('1 a win, ½ a halve, ties broken by holes up', () => {
    const t = flightTable(['a', 'b', 'c'], [
      { a: 'a', b: 'b', result: 1, up: 2 },
      { a: 'a', b: 'c', result: 0, up: 0 },
      { a: 'b', b: 'c', result: 1, up: 1 },
      { a: 'c', b: 'b', result: null, up: 3 },
    ]);
    expect(t.map((r) => [r.teamId, r.points, r.margin])).toEqual([['a', 1.5, 2], ['b', 1, -1], ['c', 0.5, -1]]);
  });
});

describe('oneBallMatch', () => {
  it('the higher team handicap gets the difference on the hardest holes', () => {
    // A off 6, B off 4: A gets a stroke on SI 1 and 2. B birdies 1 (halved after A's stroke), A bogeys 3.
    const r = oneBallMatch({ gross: pars({ 3: 5 }), handicap: 6 }, { gross: pars({ 1: 3 }), handicap: 4 }, tee, [1, 2, 3], 'net', false);
    // hole 1: A 4−1=3 v 3 halve; hole 2: A 4−1=3 v 4 → A; hole 3: A 5 v 4 → B
    expect(r).toEqual({ up: 0, played: 3, left: 0, result: 0 });
    expect(oneBallMatch({ gross: pars({ 2: null }), handicap: 0 }, { gross: pars(), handicap: 0 }, tee, [1, 2, 3], 'gross', false)).toMatchObject({ played: 1, left: 2, result: null });
  });
});

describe('a match nobody played', () => {
  const none = Array<number | null>(18).fill(null);
  it('has no result once the round is final (the rain cut its holes): not a half each', () => {
    const A = [card('p1', none), card('p2', none)];
    const B = [card('p3', none), card('p4', none)];
    expect(fourBallMatch(A, B, tee, [10, 11, 12], 'net', true)).toEqual({ up: 0, played: 0, left: 0, result: null });
    expect(oneBallMatch({ gross: none, handicap: 3 }, { gross: none, handicap: 0 }, tee, [10, 11, 12], 'net', true).result).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { STANDARD_STABLEFORD, stablefordBoard, stablefordPoints } from '@/lib/games/stableford';
import { money, payments, settlePoints } from '@/lib/games/settle';

const holes = [
  { number: 1, par: 4, strokeIndex: 1 },
  { number: 2, par: 3, strokeIndex: 3 },
  { number: 3, par: 5, strokeIndex: 2 },
] as { number: number; par: number; strokeIndex: number }[];

describe('stableford points', () => {
  it('standard: double 0, bogey 1, par 2, birdie 3, eagle 4, albatross 5; worse than double 0; better than albatross 5', () => {
    expect([-4, -3, -2, -1, 0, 1, 2, 3, 6].map((d) => stablefordPoints(d, STANDARD_STABLEFORD))).toEqual([5, 5, 4, 3, 2, 1, 0, 0, 0]);
  });
  it('the group can change them (modified Stableford)', () => {
    const mod = { albatross: 8, eagle: 5, birdie: 2, par: 0, bogey: -1, double: -3, worse: -3 };
    expect([-2, -1, 0, 1, 2, 4].map((d) => stablefordPoints(d, mod))).toEqual([5, 2, 0, -1, -3, -3]);
  });
});

describe('stableford board', () => {
  it('gross and net, with strokes on the hardest holes', () => {
    const b = stablefordBoard(holes, [{ id: 'a' }, { id: 'b' }], { a: [5, 3, 6], b: [4, null, null] }, { points: STANDARD_STABLEFORD, counts: 'net', strokes: { a: 2, b: 0 } });
    // a: bogey(1) par(2) bogey(1) = 4 gross; strokes on SI 1 and 2: par(2) par(2) par(2) = 6 net.
    expect(b[0]).toMatchObject({ gross: 4, net: 6, thru: 3 });
    expect(b[1]).toMatchObject({ gross: 2, net: 2, thru: 1 });
    expect(b[1]!.holes[1]).toBeNull();
  });
});

describe('settle up', () => {
  it('every pair settles the difference in points', () => {
    expect(settlePoints({ a: 36, b: 30, c: 30 }, 100)).toEqual({ a: 1200, b: -600, c: -600 });
    expect(settlePoints({ a: 10, b: 10 }, 500)).toEqual({ a: 0, b: 0 });
  });
  it('who pays whom, in few payments', () => {
    expect(payments({ a: 1200, b: -600, c: -600 })).toEqual([{ from: 'b', to: 'a', cents: 600 }, { from: 'c', to: 'a', cents: 600 }]);
    expect(payments({ a: 500, b: 300, c: -800 })).toEqual([{ from: 'c', to: 'a', cents: 500 }, { from: 'c', to: 'b', cents: 300 }]);
    expect(payments({ a: 0, b: 0 })).toEqual([]);
  });
  it('money text', () => {
    expect(money(600)).toBe('$6');
    expect(money(-250)).toBe('$2.50');
  });
});

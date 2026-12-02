import { describe, expect, it } from 'vitest';
import { maxOnHole, maxScoreLabel, maxScoreOf } from '@/lib/maxScore';

describe('max score per hole', () => {
  it('a number, gross over par, net over par (handicap strokes added)', () => {
    expect(maxOnHole(maxScoreOf('fixed', 10), 4, 1, 18)).toBe(10);
    expect(maxOnHole(maxScoreOf('gross', 2), 4, 1, 18)).toBe(6); // double bogey
    expect(maxOnHole(maxScoreOf('gross', 3), 3, 1, 18)).toBe(6); // triple on a par 3
    // Net double bogey: a 20 handicap gets 2 strokes on SI 1 and 1 on SI 18.
    expect(maxOnHole(maxScoreOf('net', 2), 4, 1, 20)).toBe(8);
    expect(maxOnHole(maxScoreOf('net', 2), 4, 18, 20)).toBe(7);
    expect(maxOnHole(maxScoreOf('net', 2), 4, 18, null)).toBe(6);
  });
  it('none, and labels', () => {
    expect(maxOnHole(maxScoreOf(null, null), 4, 1, 10)).toBeNull();
    expect(maxScoreOf('fixed', null)).toBeNull();
    expect(maxScoreLabel(maxScoreOf('fixed', 10))).toBe('Max 10');
    expect(maxScoreLabel(maxScoreOf('gross', 2))).toBe('Max double bogey');
    expect(maxScoreLabel(maxScoreOf('net', 4))).toBe('Max net quadruple bogey');
    expect(maxScoreLabel(maxScoreOf('gross', 6))).toBe('Max par + 6');
  });
});

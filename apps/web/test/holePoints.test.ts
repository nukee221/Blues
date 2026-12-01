import { describe, expect, it } from 'vitest';
import { nines, pointsTone } from '@/lib/holePoints';

describe('hole points grid', () => {
  it('tones against par points (the tour table: par 2)', () => {
    expect([8, 6, 4, 2, 1, 0, null].map((p) => pointsTone(p, 2))).toEqual(['better', 'better', 'better', 'par', 'bogey', 'none', 'empty']);
  });
  it('OUT and IN totals of the holes played', () => {
    const pts = [2, 4, 1, 0, 2, 2, 2, 2, 2, 6, null, null, null, null, null, null, null, null];
    expect(nines(pts)).toEqual({ out: 17, in: 6 });
    expect(nines(Array(18).fill(null))).toEqual({ out: null, in: null });
  });
});

import { describe, expect, it } from 'vitest';
import { dealPods, podName } from '@/lib/pods';

const ps = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${String(i).padStart(2, '0')}`, index: i }));

describe('deal pods', () => {
  it('balanced: a snake by handicap, sizes within one', () => {
    // p00 p01 p02 | back: p03 p04 p05 | p06 p07 p08 | back: p09
    expect(dealPods(ps(10), 3, 'balanced')).toEqual([
      ['p00', 'p05', 'p06'],
      ['p01', 'p04', 'p07'],
      ['p02', 'p03', 'p08', 'p09'],
    ]);
  });
  it('random: everyone placed once', () => {
    const pods = dealPods(ps(16), 4, 'random', () => 0.3);
    expect(pods.flat().sort()).toEqual(ps(16).map((p) => p.id));
    expect(pods.every((p) => p.length === 4)).toBe(true);
  });
  it('more pods than players: one each', () => {
    expect(dealPods(ps(2), 5, 'balanced')).toHaveLength(2);
  });
  it('names', () => {
    expect([podName(0), podName(1)]).toEqual(['Pod A', 'Pod B']);
  });
});

describe('pod points', () => {
  it('halves as ½', async () => {
    const { formatPodPoints } = await import('@/lib/pods');
    expect([0, 0.5, 1, 2.5].map(formatPodPoints)).toEqual(['0', '½', '1', '2½']);
  });
});

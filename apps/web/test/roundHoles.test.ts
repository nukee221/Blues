import { describe, expect, it } from 'vitest';
import { countedScores, holesEveryoneFinished, holesLabel, holesToFinish } from '@/lib/roundHoles';

describe('rain-shortened rounds', () => {
  it('keeps only the counted holes; null keeps all', () => {
    const s = [1, 9, 10, 18].map((hole) => ({ hole }));
    expect(countedScores(s, [1, 2, 3, 4, 5, 6, 7, 8, 9]).map((x) => x.hole)).toEqual([1, 9]);
    expect(countedScores(s, null)).toBe(s);
  });
  it('holes to finish and labels', () => {
    expect(holesToFinish(18, null)).toBe(18);
    expect(holesToFinish(18, [10, 11, 12])).toBe(3);
    expect(holesLabel([3, 1, 2, 4, 5, 6, 7, 8, 9])).toBe('holes 1–9');
    expect(holesLabel([1, 2, 3, 7])).toBe('holes 1–3, 7');
    expect(holesLabel([5])).toBe('hole 5');
  });
  it('the holes every player finished', () => {
    const sc = [
      ...[1, 2, 3].map((hole) => ({ player_id: 'a', hole, gross: 4 })),
      ...[1, 2].map((hole) => ({ player_id: 'b', hole, gross: 4 })),
      { player_id: 'b', hole: 3, gross: null },
    ];
    expect(holesEveryoneFinished(['a', 'b'], sc, [1, 2, 3, 4])).toEqual([1, 2]);
    expect(holesEveryoneFinished([], sc, [1, 2])).toEqual([]);
  });
});

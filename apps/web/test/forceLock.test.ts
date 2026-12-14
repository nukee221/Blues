import { describe, expect, it } from 'vitest';
import { holesText, lockedByCommissioner, missingHoles } from '@/lib/forceLock';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
describe('force lock', () => {
  it('finds players still in with missing holes', () => {
    const card = {
      players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C', withdrawn: true }, { id: 'd', name: 'D' }],
      holes,
      scores: { a: holes.map(() => 4), b: holes.map((h) => (h.number >= 16 ? null : 4)), c: [], d: holes.map((h) => (h.number === 3 || h.number === 7 ? null : 4)) },
    };
    expect(missingHoles(card)).toEqual([{ playerId: 'b', name: 'B', holes: [16, 17, 18] }, { playerId: 'd', name: 'D', holes: [3, 7] }]);
  });
  it('describes the holes', () => {
    expect(holesText([16, 17, 18], 18)).toBe('holes 16–18');
    expect(holesText([3, 7], 18)).toBe('holes 3, 7');
    expect(holesText([9], 18)).toBe('hole 9');
    expect(holesText([1, 2, 5, 6, 7], 18)).toBe('holes 1, 2, 5–7');
    expect(holesText(holes.map((h) => h.number), 18)).toBe('all 18 holes');
  });
  it('a lock with fewer than two signatures is the commissioner’s', () => {
    expect(lockedByCommissioner(true, 0)).toBe(true);
    expect(lockedByCommissioner(true, 1)).toBe(true);
    expect(lockedByCommissioner(true, 2)).toBe(false);
    expect(lockedByCommissioner(false, 0)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { drawByStandings } from '@/lib/teams';

const field = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, points: 1000 - i * 10, index: null }));

describe('teams based on points', () => {
  it('teams of 2: 1st with last, 2nd with second-to-last', () => {
    expect(drawByStandings(field(8), 2)).toEqual([['p1', 'p8'], ['p2', 'p7'], ['p3', 'p6'], ['p4', 'p5']]);
  });
  it('an odd field: the middle player is the one short, never the leader', () => {
    expect(drawByStandings(field(7), 2)).toEqual([['p1', 'p7'], ['p2', 'p6'], ['p3', 'p5'], ['p4']]);
  });
  it('teams of 3 snake through the standings', () => {
    expect(drawByStandings(field(6), 3)).toEqual([['p1', 'p4', 'p5'], ['p2', 'p3', 'p6']]);
  });
  it('players with no points yet come last, lowest handicap first; the order given does not matter', () => {
    const ps = [{ id: 'new-hi', points: null, index: 20 }, { id: 'b', points: 300, index: 10 }, { id: 'new-lo', points: null, index: 5 }, { id: 'a', points: 500, index: 15 }];
    expect(drawByStandings(ps, 2)).toEqual([['a', 'new-hi'], ['b', 'new-lo']]);
  });
});

import { describe, expect, it } from 'vitest';
import { autoFlights } from '@/lib/memberGuest';

const sizes = (teams: number, flights: number) => {
  const of = Object.values(autoFlights(Array.from({ length: teams }, (_, i) => ({ id: `t${i}`, hcp: i })), flights));
  return 'ABCD'.slice(0, flights).split('').map((f) => of.filter((x) => x === f).length);
};

describe('member/guest flights', () => {
  it('are as even as possible: no team is left alone while another flight has room', () => {
    expect(sizes(10, 4)).toEqual([3, 3, 2, 2]);
    expect(sizes(9, 4)).toEqual([3, 2, 2, 2]);
    expect(sizes(7, 3)).toEqual([3, 2, 2]);
    expect(sizes(8, 4)).toEqual([2, 2, 2, 2]);
  });
  it('go by handicap: the lowest in A, a team without one last', () => {
    expect(autoFlights([{ id: 'none', hcp: null }, { id: 'high', hcp: 40 }, { id: 'low', hcp: 4 }, { id: 'mid', hcp: 12 }], 2)).toEqual({ low: 'A', mid: 'A', high: 'B', none: 'B' });
  });
});

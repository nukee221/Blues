import { describe, expect, it } from 'vitest';
import { flightRows, flightsInUse } from '@/lib/flights';

describe('flights', () => {
  const rows = [
    { playerId: 'a', position: 1, tied: false },
    { playerId: 'b', position: 2, tied: true },
    { playerId: 'c', position: 2, tied: true },
    { playerId: 'd', position: 4, tied: false },
    { playerId: 'e', position: 5, tied: false },
    { playerId: 'w', position: 0, tied: false },
  ];
  const flights = { a: 'A', b: 'B', c: 'A', d: 'B', e: 'B', w: 'B' };
  it('re-places each flight among itself', () => {
    expect(flightRows(rows, flights, 'A').map((r) => [r.playerId, r.position, r.tied])).toEqual([['a', 1, false], ['c', 2, false]]);
    expect(flightRows(rows, flights, 'B').map((r) => [r.playerId, r.position, r.tied])).toEqual([['b', 1, false], ['d', 2, false], ['e', 3, false], ['w', 0, false]]);
  });
  it('keeps ties inside a flight', () => {
    expect(flightRows(rows, { b: 'C', c: 'C' }, 'C').map((r) => [r.position, r.tied])).toEqual([[1, true], [1, true]]);
  });
  it('lists the flights in use in order', () => {
    expect(flightsInUse(flights)).toEqual(['A', 'B']);
    expect(flightsInUse({})).toEqual([]);
  });
});

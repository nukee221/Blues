import { describe, expect, it } from 'vitest';
import { calcuttaResult, halfBack } from '../src/calcutta';

const lots = [
  { playerId: 'a', priceCents: 20000, halfBack: false },
  { playerId: 'b', priceCents: 15000, halfBack: true },
  { playerId: 'c', priceCents: 10000, halfBack: false },
  { playerId: 'd', priceCents: 5000, halfBack: false },
];

describe('calcuttaResult', () => {
  it('takes the cuts off the top and pays the places', () => {
    const r = calcuttaResult(lots, [{ name: 'Club', pct: 10 }], [50, 30, 20], [
      { playerId: 'c', position: 1, tied: false },
      { playerId: 'a', position: 2, tied: false },
      { playerId: 'b', position: 3, tied: false },
      { playerId: 'd', position: 4, tied: false },
    ]);
    expect(r.pot).toBe(50000);
    expect(r.cuts).toEqual([{ name: 'Club', pct: 10, amount: 5000 }]);
    expect(r.purse).toBe(45000);
    expect(r.payouts.map((p) => [p.playerId, p.amount])).toEqual([['c', 22500], ['a', 13500], ['b', 9000]]);
  });

  it('players tied share the places they cover', () => {
    const r = calcuttaResult(lots, [], [50, 30, 20], [
      { playerId: 'a', position: 1, tied: false },
      { playerId: 'b', position: 2, tied: true },
      { playerId: 'c', position: 2, tied: true },
      { playerId: 'd', position: 4, tied: false },
    ]);
    expect(r.payouts.map((p) => [p.playerId, p.position, p.amount])).toEqual([['a', 1, 25000], ['b', 2, 12500], ['c', 2, 12500]]);
  });

  it('a placed player nobody bought is flagged; no placings yet means no payouts', () => {
    const r = calcuttaResult(lots.slice(1), [], [100], [{ playerId: 'a', position: 1, tied: false }]);
    expect(r.payouts).toEqual([{ playerId: 'a', position: 1, tied: false, amount: 30000, unsold: true }]);
    expect(calcuttaResult(lots, [], [100], null).payouts).toEqual([]);
  });
});

describe('halfBack', () => {
  it('the player pays half the price and gets half the winnings', () => {
    expect(halfBack(15001, 9001)).toEqual({ playerPays: 7501, buyerGets: 4501, playerGets: 4500 });
  });
});

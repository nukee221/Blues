import { describe, expect, it } from 'vitest';
import { cashAppLink, cleanCashApp, cleanVenmo, netBalances, payNote, settle, venmoLink } from '@/lib/settleUp';

describe('settle up', () => {
  it('adds every game, then the fewest payments', () => {
    const games = { skins: { a: 600, b: -300, c: -300 }, nassau: { a: -200, b: 400, c: -200 } };
    expect(netBalances(games)).toEqual({ a: 400, b: 100, c: -500 });
    expect(settle(games)).toEqual([{ from: 'c', to: 'a', cents: 400 }, { from: 'c', to: 'b', cents: 100 }]);
  });
  it('games that cancel out leave nothing to pay', () => {
    expect(settle({ skins: { a: 500, b: -500 }, wolf: { a: -500, b: 500 } })).toEqual([]);
  });
  it('cleans handles typed any way', () => {
    expect(cleanVenmo('@Stephen-Bonuchi')).toBe('Stephen-Bonuchi');
    expect(cleanVenmo('https://venmo.com/u/stephen_b')).toBe('stephen_b');
    expect(cleanVenmo('abc')).toBeNull();
    expect(cleanVenmo('')).toBeNull();
    expect(cleanCashApp('$StephenB')).toBe('StephenB');
    expect(cleanCashApp('https://cash.app/$StephenB')).toBe('StephenB');
    expect(cleanCashApp('$1abc')).toBeNull();
  });
  it('links', () => {
    expect(venmoLink('stephen_b', 1450, 'Golf at Cherokee: Skins + Nassau')).toBe('https://venmo.com/stephen_b?txn=pay&amount=14.50&note=Golf%20at%20Cherokee%3A%20Skins%20%2B%20Nassau');
    expect(cashAppLink('StephenB', 1400)).toBe('https://cash.app/$StephenB/14.00');
    expect(payNote('Cherokee', ['Skins', 'Nassau'])).toBe('Golf at Cherokee: Skins + Nassau');
  });
});

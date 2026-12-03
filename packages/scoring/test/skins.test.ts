import { describe, expect, it } from 'vitest';
import { skinsResult } from '../src/skins';
import type { TeeInfo } from '../src/types';

const tee: TeeInfo = {
  rating: 72, slope: 113, par: 72,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
};
const pars = (over: Record<number, number> = {}) => Array.from({ length: 18 }, (_, i) => over[i + 1] ?? 4);

describe('skinsResult', () => {
  it('gives a hole to the one low score; ties carry to the next hole', () => {
    const cards = [
      { playerId: 'a', playing: 0, gross: pars({ 1: 3, 3: 3 }) },
      { playerId: 'b', playing: 0, gross: pars({ 2: 5, 3: 5 }) },
      { playerId: 'c', playing: 0, gross: pars({ 1: 5 }) },
    ];
    const r = skinsResult(cards, tee, 'gross', true, 3000, true);
    expect(r.holes[0]).toMatchObject({ hole: 1, winnerId: 'a', skins: 1 });
    expect(r.holes[1]).toMatchObject({ hole: 2, winnerId: null, skins: 0, carried: true });
    expect(r.holes[2]).toMatchObject({ hole: 3, winnerId: 'a', skins: 2 });
    // holes 4–18 all tied: carried off the end
    expect(r.skinsWon).toBe(3);
    expect(r.leftover).toBe(15);
    expect(r.pot).toBe(9000);
    expect(r.perSkin).toBe(3000);
    expect(r.players).toEqual([{ playerId: 'a', skins: 3, amount: 9000 }]);
  });

  it('without carry-overs a tie wins nothing and the next hole is worth one', () => {
    const cards = [
      { playerId: 'a', playing: 0, gross: pars({ 2: 3 }) },
      { playerId: 'b', playing: 0, gross: pars({ 5: 3 }) },
    ];
    const r = skinsResult(cards, tee, 'gross', false, 1000, true);
    expect(r.holes[1]).toMatchObject({ winnerId: 'a', skins: 1 });
    expect(r.holes[0]).toMatchObject({ winnerId: null, carried: false });
    expect(r.skinsWon).toBe(2);
    expect(r.perSkin).toBe(1000);
    expect(r.players.map((p) => [p.playerId, p.skins, p.amount])).toEqual([['a', 1, 1000], ['b', 1, 1000]]);
  });

  it('net uses handicap strokes on the hardest holes', () => {
    const cards = [
      { playerId: 'a', playing: 1, gross: pars({ 1: 4 }) }, // net 3 on stroke index 1
      { playerId: 'b', playing: 0, gross: pars({ 1: 3 }) },
    ];
    expect(skinsResult(cards, tee, 'net', true, 0, true).holes[0]).toMatchObject({ winnerId: null, carried: true });
    expect(skinsResult(cards, tee, 'gross', true, 0, true).holes[0]).toMatchObject({ winnerId: 'b' });
  });

  it('waits for every player on a hole until the round is final; carry passes over waiting holes', () => {
    const a = pars({ 1: 3 });
    const b = pars({ 2: 3 });
    b[0] = null as unknown as number; // b has not scored hole 1 yet
    const live = skinsResult([{ playerId: 'a', playing: 0, gross: a }, { playerId: 'b', playing: 0, gross: b }], tee, 'gross', true, 0, false);
    expect(live.holes[0]).toMatchObject({ waiting: true, winnerId: null });
    expect(live.holes[1]).toMatchObject({ winnerId: 'b', skins: 1 });
    const final = skinsResult([{ playerId: 'a', playing: 0, gross: a }, { playerId: 'b', playing: 0, gross: b }], tee, 'gross', true, 0, true);
    expect(final.holes[0]).toMatchObject({ waiting: false, winnerId: 'a', skins: 1 });
  });

  it('splits the pot to whole cents, largest share to the most skins; nobody wins when no skins', () => {
    const cards = [
      { playerId: 'a', playing: 0, gross: pars({ 1: 3, 2: 3 }) },
      { playerId: 'b', playing: 0, gross: pars({ 3: 3 }) },
      { playerId: 'c', playing: 0, gross: pars() },
    ];
    const r = skinsResult(cards, tee, 'gross', false, 1000, true); // pot 3000 / 3 skins
    expect(r.perSkin).toBe(1000);
    const odd = skinsResult(cards.slice(0, 2), tee, 'gross', false, 500, true); // pot 1000 / 3 skins
    expect(odd.perSkin).toBe(333);
    expect(odd.players).toEqual([{ playerId: 'a', skins: 2, amount: 666 }, { playerId: 'b', skins: 1, amount: 333 }]);
    const none = skinsResult([{ playerId: 'a', playing: 0, gross: pars() }, { playerId: 'b', playing: 0, gross: pars() }], tee, 'gross', true, 1000, true);
    expect(none.skinsWon).toBe(0);
    expect(none.perSkin).toBe(0);
    expect(none.players).toEqual([]);
  });

  it('a hole nobody played is skipped', () => {
    const cards = [{ playerId: 'a', playing: 0, gross: Array(18).fill(null) }, { playerId: 'b', playing: 0, gross: Array(18).fill(null) }];
    const r = skinsResult(cards, tee, 'gross', true, 0, true);
    expect(r.holes.every((h) => h.winnerId === null && !h.carried)).toBe(true);
    expect(r.leftover).toBe(0);
  });
});

describe('skinsResult, rain-shortened', () => {
  it('only the counted holes are played for, with strokes still over 18', () => {
    const cards = [
      { playerId: 'a', playing: 9, gross: pars({ 9: 4, 10: 3 }) }, // stroke on 1–9: net 3 everywhere on the front
      { playerId: 'b', playing: 0, gross: pars({ 10: 3 }) },
    ];
    const r = skinsResult(cards, tee, 'net', true, 0, true, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.holes.map((h) => h.hole)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.players).toEqual([{ playerId: 'a', skins: 9, amount: 0 }]);
  });
});

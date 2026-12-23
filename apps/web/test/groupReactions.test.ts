import { describe, expect, it } from 'vitest';
import { groupLabel, groupsLinked, lastHoleText, reactionInput } from '@/lib/groupReactions';
import type { WolfHole } from '@/lib/games/wolf';

describe('wolf across groups', () => {
  it('reactions: an emoji from the set or a short message', () => {
    expect(reactionInput({ emoji: '🔥' })).toEqual({ emoji: '🔥', body: null });
    expect(reactionInput({ emoji: '💩' })).toBeNull();
    expect(reactionInput({ body: '  Pay   up! ' })).toEqual({ emoji: null, body: 'Pay up!' });
    expect(reactionInput({ body: 'x'.repeat(61) })).toBeNull();
    expect(reactionInput({ body: '   ' })).toBeNull();
    expect(reactionInput({ emoji: '🔥', body: 'hi' })).toBeNull();
  });
  it('labels a group by its players', () => {
    expect(groupLabel(['Riley'])).toBe('Riley');
    expect(groupLabel(['Riley', 'Sam', 'Pat'])).toBe('Riley, Sam and Pat');
  });
  it('the last finished hole', () => {
    const names: Record<string, string> = { a: 'Riley', b: 'Sam', c: 'Pat' };
    const h = (hole: number, wolf: string, pick: WolfHole['pick'], result: WolfHole['result'], p: number): WolfHole => ({ hole, wolf, pick, result, points: { [wolf]: p } });
    const n = (id: string) => names[id]!;
    expect(lastHoleText([h(1, 'a', 'b', 'won', 1), h(2, 'b', 'lone', 'lost', -4), h(3, 'c', null, 'open', 0)], n)).toBe('Hole 2: Sam lone wolf, lost (-4)');
    expect(lastHoleText([h(1, 'a', 'b', 'halved', 0)], n)).toBe('Hole 1: Riley took Sam, halved');
    expect(lastHoleText([h(1, 'a', 'blind', 'won', 6)], n)).toBe('Hole 1: Riley blind wolf, won (+6)');
    expect(lastHoleText([h(1, 'a', null, 'open', 0)], n)).toBeNull();
  });
  it('groups are together through a club or the tour', () => {
    expect(groupsLinked({ clubs: [], onTour: true }, { clubs: [], onTour: true })).toBe(true);
    expect(groupsLinked({ clubs: ['x'], onTour: false }, { clubs: ['x', 'y'], onTour: false })).toBe(true);
    expect(groupsLinked({ clubs: ['x'], onTour: true }, { clubs: ['y'], onTour: false })).toBe(false);
  });
});

import { gameLines, lastHoleBest } from '@/lib/groupGames';
describe('other groups: a line per game', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const players = [{ id: 'a', name: 'Sam' }, { id: 'b', name: 'Lee' }, { id: 'c', name: 'Pat' }];
  const scores = { a: [3, 4, ...Array(16).fill(null)], b: [4, 4, ...Array(16).fill(null)], c: [4, 5, ...Array(16).fill(null)] };
  it('skins and wolf', () => {
    const lines = gameLines([
      { kind: 'wolf', settings: { order: ['a', 'b', 'c'], blind: false, lastPlaceWolf: false, counts: 'gross', strokes: {}, picks: { '1': 'lone' } } },
      { kind: 'skins', settings: { counts: 'gross', carry: true, strokes: {}, money: 'skin' } },
    ], holes, players, scores);
    expect(lines[0]).toBe('Skins: Sam 1');
    expect(lines[1]).toBe('Wolf: Sam +4, Lee -2, Pat -2');
  });
  it('the last hole everyone finished, and who did best', () => {
    expect(lastHoleBest(holes, players, scores)).toEqual({ thru: 2, text: 'Hole 2: Sam & Lee par 4' });
    expect(lastHoleBest(holes, players, { a: [3], b: [4], c: [4] })).toEqual({ thru: 1, text: 'Hole 1: Sam birdie 3' });
  });
  it('a player who left early doesn’t hold the group back, and counts on the holes they played (HQ #34)', () => {
    expect(lastHoleBest(holes, players, { a: [3, 4], b: [4, 4], c: [4] }, new Set(['c'])).thru).toBe(2);
    expect(lastHoleBest(holes, players, { a: [4], b: [4], c: [3] }, new Set(['c'])).text).toBe('Hole 1: Pat birdie 3');
    expect(lastHoleBest(holes, players, { a: [4], b: [4], c: [3] }, new Set(['a', 'b', 'c'])).thru).toBeNull();
  });
});

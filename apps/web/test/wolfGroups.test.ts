import { describe, expect, it } from 'vitest';
import { groupLabel, groupsLinked, lastHoleText, reactionInput } from '@/lib/wolfGroups';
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

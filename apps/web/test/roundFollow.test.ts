import { describe, expect, it } from 'vitest';
import { followLines, linkOpen } from '@/lib/roundFollow';
import { isPublicPath } from '@/lib/publicPaths';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: i === 2 ? 3 : 4, strokeIndex: i + 1 }));
const order = holes.map((h) => h.number);
const from10 = [...order.slice(9), ...order.slice(0, 9)];
const row = (...pairs: [number, number][]) => holes.map((h) => pairs.find((p) => p[0] === h.number)?.[1] ?? null);
const p = (id: string, leftAfter: number | null = null) => ({ id, name: `Name ${id}`, leftAfter });

describe('following a round by link', () => {
  it('opens only on the day of the round', () => {
    expect(linkOpen('2027-05-01', '2027-05-01')).toBe(true);
    expect(linkOpen('2027-05-01', '2027-05-02')).toBe(false);
    expect(linkOpen('2027-05-01', '2027-04-30')).toBe(false);
  });
  it('adds up each player and names the hole the group is on', () => {
    const r = followLines({ holes, order, players: [p('a'), p('b')], scores: { a: row([1, 5], [2, 4], [3, 2]), b: row([1, 4], [2, 4]) } });
    expect(r.lines.map((l) => [l.name, l.gross, l.toPar, l.thru])).toEqual([['Name a', 11, 0, 3], ['Name b', 8, 0, 2]]);
    expect(r.hole).toBe(3); // b still needs a score on 3
    expect(followLines({ holes, order, players: [p('a'), p('b')], scores: { a: row([1, 5]), b: row([1, 4]) } }).hole).toBe(2);
  });
  it('starts on the first hole played, and has no hole once every hole is in', () => {
    const none = { a: row() };
    expect(followLines({ holes, order: from10, players: [p('a')], scores: none }).hole).toBe(10);
    expect(followLines({ holes, order: from10, players: [p('a')], scores: { a: row([10, 4], [18, 4]) } }).hole).toBe(1);
    expect(followLines({ holes, order: from10, players: [p('a')], scores: { a: row(...order.map((h): [number, number] => [h, 4])) } }).hole).toBeNull();
  });
  it('doesn’t wait for, or count past, a player who left early', () => {
    const r = followLines({ holes, order, players: [p('a'), p('b', 1)], scores: { a: row([1, 4], [2, 4]), b: row([1, 4], [2, 9]) } });
    expect(r.hole).toBe(3);
    expect(r.lines[1]).toMatchObject({ gross: 4, thru: 1, leftAfter: 1 });
    expect(r.lines[1]!.scores[1]).toBeNull();
    expect(followLines({ holes, order, players: [p('a', 2), p('b', 1)], scores: { a: row([1, 4], [2, 4]), b: row([1, 4]) } }).hole).toBeNull();
  });
  it('a scramble shows the teams, and no empty line for each player', () => {
    const r = followLines({ holes, order, players: [p('a'), p('b'), p('c')], scores: { a: row(), b: row(), c: row([1, 6]) },
      teams: [{ name: 'Name a & Name b', scores: row([1, 3], [2, 4]) }] });
    expect(r.lines.map((l) => [l.name, l.gross, l.toPar, l.thru])).toEqual([['Name a & Name b', 7, -1, 2], ['Name c', 6, 2, 1]]);
    expect(r.hole).toBe(2); // c, on no team, still needs a score on 2
  });
  it('opens without signing in, and nothing that only looks like it', () => {
    expect(isPublicPath('/follow/abc')).toBe(true);
    expect(isPublicPath('/followers')).toBe(false);
  });
});

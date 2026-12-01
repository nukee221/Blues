import { describe, expect, it } from 'vitest';
import { podSeeds, podStandings, roundRobin, type PodResult } from '../src/pods';

describe('round robin', () => {
  it('every pair plays once', () => {
    const pairs = roundRobin(['a', 'b', 'c', 'd']);
    expect(pairs).toHaveLength(6);
    const keys = new Set(pairs.map(([x, y]) => [x, y].sort().join('-')));
    expect(keys.size).toBe(6);
  });
  it('a pod of 1 has no matches', () => {
    expect(roundRobin(['a'])).toEqual([]);
  });
});

describe('pod standings', () => {
  const r = (a: string, b: string, result: PodResult['result']): PodResult => ({ a, b, result });
  it('win 1, halve ½, loss 0; most points first', () => {
    const rows = podStandings(['a', 'b', 'c'], [r('a', 'b', 'a'), r('a', 'c', 'halved'), r('b', 'c', 'b')]);
    expect(rows.map((x) => [x.playerId, x.points, x.won, x.halved, x.lost, x.position])).toEqual([
      ['a', 1.5, 1, 1, 0, 1],
      ['b', 1, 1, 0, 1, 2],
      ['c', 0.5, 0, 1, 1, 3],
    ]);
  });
  it('two tied: head to head decides', () => {
    // a and b both 1 point; b beat a.
    const rows = podStandings(['a', 'b', 'c'], [r('a', 'b', 'b'), r('a', 'c', 'a'), r('b', 'c', 'c')]);
    // a 1, b 1, c 1: a three-way tie -> commissioner decides
    expect(rows.every((x) => x.needsDecision)).toBe(true);
    const two = podStandings(['a', 'b', 'c', 'd'], [r('a', 'b', 'b'), r('a', 'c', 'a'), r('b', 'c', 'c'), r('a', 'd', 'a'), r('b', 'd', 'b'), r('c', 'd', 'd')]);
    // a 2, b 2, c 1, d 1: a/b by head to head (b), c/d by head to head (d)
    expect(two.map((x) => [x.playerId, x.position, x.needsDecision])).toEqual([['b', 1, false], ['a', 2, false], ['d', 3, false], ['c', 4, false]]);
  });
  it('a halved head to head, or a 3-way tie, waits for the commissioner; their order is used once given', () => {
    const results = [r('a', 'b', 'halved')];
    const open = podStandings(['a', 'b'], results);
    expect(open.map((x) => [x.position, x.needsDecision])).toEqual([[1, true], [1, true]]);
    const decided = podStandings(['a', 'b'], results, { b: 1, a: 2 });
    expect(decided.map((x) => [x.playerId, x.position, x.needsDecision])).toEqual([['b', 1, false], ['a', 2, false]]);
  });
  it('unplayed matches count for nothing; played counts what is in', () => {
    const rows = podStandings(['a', 'b'], [r('a', 'b', null)]);
    expect(rows.map((x) => x.played)).toEqual([0, 0]);
  });
});

describe('knockout seeds from the pods', () => {
  const row = (playerId: string, points: number, position: number, needsDecision = false) => ({ playerId, points, position, needsDecision, played: 0, won: 0, halved: 0, lost: 0 });
  const pods = [
    [row('a1', 3, 1), row('a2', 2, 2), row('a3', 1, 3)],
    [row('b1', 2.5, 1), row('b2', 2.5, 2), row('b3', 0, 3)],
    [row('c1', 3, 1), row('c2', 1, 2), row('c3', 0, 3)],
  ];
  it('pod winners first by points, then runners-up by points; 7 advance', () => {
    // winners: a1 3, c1 3 (pod order breaks the level), b1 2.5; runners-up: b2 2.5, a2 2, c2 1; then a3 1
    expect(podSeeds(pods, 7)).toEqual({ seeds: ['a1', 'c1', 'b1', 'b2', 'a2', 'c2', 'a3'], blocked: false });
  });
  it('an undecided tie in a place the seeds reach blocks; one below does not', () => {
    const tied = [pods[0]!, [row('b1', 2, 1, true), row('b2', 2, 1, true), row('b3', 0, 3)], pods[2]!];
    expect(podSeeds(tied, 3).blocked).toBe(true);
    const low = [pods[0]!, pods[1]!, [row('c1', 3, 1), row('c2', 0, 2, true), row('c3', 0, 2, true)]];
    expect(podSeeds(low, 3).blocked).toBe(false);
  });
});

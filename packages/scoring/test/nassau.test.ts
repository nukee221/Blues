import { describe, expect, it } from 'vitest';
import { nassauMatch, nassauPool } from '../src/nassau';
import type { TeeInfo } from '../src/types';

const tee: TeeInfo = {
  rating: 72, slope: 113, par: 72,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
};
const pars = (over: Record<number, number | null> = {}) => Array.from({ length: 18 }, (_, i) => (i + 1 in over ? (over[i + 1] ?? null) : 4));
const card = (playerId: string, gross: (number | null)[], playing = 0) => ({ playerId, playing, gross });

describe('nassauMatch', () => {
  it('settles front, back and overall; halved holes push', () => {
    const r = nassauMatch(card('a', pars({ 1: 3 })), card('b', pars({ 12: 3 })), tee, 'gross', 500, false);
    expect(r.bets.map((b) => [b.segment, b.press, b.up, b.result])).toEqual([
      ['front', 0, 1, 1],
      ['back', 0, -1, -1],
      ['overall', 0, 0, 0],
    ]);
    expect(r.units).toBe(0);
    expect(r.amount).toBe(0);
  });

  it('auto-presses at 2 down, from the next hole to the end of the nine', () => {
    // b wins 1 and 2 (front 2 down for a, overall 2 down): presses start on hole 3, to 9 and to 18.
    const r = nassauMatch(card('a', pars({ 1: 5, 2: 5, 5: 3 })), card('b', pars()), tee, 'gross', 1000, true);
    const front = r.bets.filter((b) => b.segment === 'front');
    expect(front.map((b) => [b.press, b.from, b.up, b.result])).toEqual([[0, 1, -1, -1], [1, 3, 1, 1]]);
    const overall = r.bets.filter((b) => b.segment === 'overall');
    expect(overall.map((b) => [b.press, b.from, b.up, b.result])).toEqual([[0, 1, -1, -1], [1, 3, 1, 1]]);
    // front -1, press +1, back 0, overall -1, press +1
    expect(r.units).toBe(0);
  });

  it('a press can be pressed in turn', () => {
    // b wins 1–4: main 2 down after 2 (press from 3), press 2 down after 4 (press from 5); main is 4 down.
    const r = nassauMatch(card('a', pars({ 1: 5, 2: 5, 3: 5, 4: 5 })), card('b', pars()), tee, 'gross', 100, true);
    const front = r.bets.filter((b) => b.segment === 'front');
    expect(front.map((b) => [b.press, b.from, b.up])).toEqual([[0, 1, -4], [1, 3, -2], [2, 5, 0]]);
    // front: -1 -1 0; overall (also pressed twice): -1 -1 0; back 0
    expect(r.units).toBe(-4);
    expect(r.amount).toBe(-400);
  });

  it('no press when a side goes 2 down on the last hole of the nine', () => {
    const r = nassauMatch(card('a', pars({ 8: 5, 9: 5 })), card('b', pars()), tee, 'gross', 100, true);
    expect(r.bets.filter((b) => b.segment === 'front')).toHaveLength(1);
    expect(r.bets.filter((b) => b.segment === 'overall')).toHaveLength(2);
  });

  it('net: the higher handicap gets the difference on the hardest holes', () => {
    // a plays off 3, b off 1: a gets a stroke on SI 1 and 2 only.
    const r = nassauMatch(card('a', pars({ 1: 5, 2: 5 }), 3), card('b', pars(), 1), tee, 'net', 100, true);
    expect(r.bets.map((b) => b.up)).toEqual([0, 0, 0]);
  });

  it('waits at the first unscored hole until final', () => {
    const r = nassauMatch(card('a', pars({ 1: 3, 2: null, 3: 3 })), card('b', pars()), tee, 'gross', 100, false);
    expect(r.bets[0]).toMatchObject({ segment: 'front', up: 1, result: null, left: 8 });
    expect(r.units).toBe(0);
    const f = nassauMatch(card('a', pars({ 1: 3, 2: null, 3: 3 })), card('b', pars()), tee, 'gross', 100, true);
    expect(f.bets[0]).toMatchObject({ up: 2, result: 1, left: 0 });
  });

  it('rain-shortened to the front nine: one bet only', () => {
    const r = nassauMatch(card('a', pars({ 1: 3 })), card('b', pars()), tee, 'gross', 100, true, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.bets.map((b) => b.segment)).toEqual(['front']);
    expect(r.amount).toBe(100);
  });
});

describe('nassauMatch from another hole (shotgun start)', () => {
  const none = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, null]));
  const seg = (r: ReturnType<typeof nassauMatch>, s: string) => r.bets.filter((b) => b.segment === s).map((b) => [b.press, b.from, b.up, b.left, b.result]);

  it('off 10: the back nine counts as soon as it is played', () => {
    const back = (n: number) => ({ ...none, ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 10, n])) });
    const r = nassauMatch(card('a', pars(back(3))), card('b', pars(back(4))), tee, 'gross', 500, false, null, 10);
    expect(seg(r, 'back')[0]).toEqual([0, 10, 9, 0, 1]);
    expect(seg(r, 'front')).toEqual([[0, 1, 0, 9, null]]);
    expect(seg(r, 'overall')[0]).toEqual([0, 10, 9, 9, null]);
  });
  it('presses start on the next hole played, and the overall press runs on to hole 9', () => {
    // b wins 17 and 18, a wins hole 1.
    const r = nassauMatch(card('a', pars({ 17: 5, 18: 5, 1: 3 })), card('b', pars()), tee, 'gross', 500, true, null, 10);
    expect(seg(r, 'back')).toEqual([[0, 10, -2, 0, -1]]); // 2 down on the last hole of the nine: no press
    expect(seg(r, 'overall')).toEqual([[0, 10, -1, 0, -1], [1, 1, 1, 0, 1]]);
    expect(seg(r, 'front')).toEqual([[0, 1, 1, 0, 1]]);
    expect(r.units).toBe(0);
  });
  it('off 5: the front nine is 5-9 and then 1-4', () => {
    // a wins 9 and 1: the front bet reaches 2 up on hole 1, so its press starts on 2.
    const r = nassauMatch(card('a', pars({ 9: 3, 1: 3 })), card('b', pars()), tee, 'gross', 500, true, null, 5);
    expect(seg(r, 'front')).toEqual([[0, 5, 2, 0, 1], [1, 2, 0, 0, 0]]);
  });
  it('waits at the first hole in playing order without a score', () => {
    const r = nassauMatch(card('a', pars({ ...none, 10: 3, 12: 3 })), card('b', pars({ ...none, 10: 4, 12: 4 })), tee, 'gross', 500, false, null, 10);
    expect(seg(r, 'back')).toEqual([[0, 10, 1, 8, null]]);
  });
});

describe('nassauPool', () => {
  it('splits the pot three ways; ties split a share', () => {
    const cards = [
      card('a', pars({ 1: 3 })),
      card('b', pars({ 10: 3 })),
      card('c', pars({ 5: 3, 12: 5 })),
    ];
    const r = nassauPool(cards, tee, 'gross', 1000, true);
    expect(r.pot).toBe(3000);
    expect(r.segments.map((s) => [s.segment, s.low, s.winners, s.share, s.each])).toEqual([
      ['front', 35, ['a', 'c'], 1000, 500],
      ['back', 35, ['b'], 1000, 1000],
      ['overall', 71, ['a', 'b'], 1000, 500],
    ]);
  });

  it('net uses each player’s full handicap; waits for everyone before final', () => {
    const cards = [card('a', pars(), 0), card('b', pars({ 1: 5, 2: 5 }), 2)];
    const r = nassauPool(cards, tee, 'net', 0, false);
    expect(r.segments[0]).toMatchObject({ low: 36, winners: ['a', 'b'] });
    const w = nassauPool([card('a', pars()), card('b', pars({ 9: null }))], tee, 'gross', 0, false);
    expect(w.segments[0]).toMatchObject({ waiting: true, winners: [] });
    expect(w.segments[1]).toMatchObject({ waiting: false, winners: ['a', 'b'] });
  });
});

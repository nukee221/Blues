import { describe, expect, it } from 'vitest';
import { draftState, lineupState, ryderAwards, ryderSegments, ryderTotals, snakeTeam } from '../src/ryderCup';

describe('Ryder Cup snake draft', () => {
  it('first team picks 1st, the other 2nd and 3rd, then 4th and 5th back to the first …', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => snakeTeam(n, 'red'))).toEqual(['red', 'blue', 'blue', 'red', 'red', 'blue', 'blue', 'red']);
    expect(snakeTeam(1, 'blue')).toBe('blue');
    expect(snakeTeam(2, 'blue')).toBe('red');
  });
  it('state: captains on their teams, who is on the clock, who is left; done when everyone is picked', () => {
    const field = ['rc', 'bc', 'p1', 'p2', 'p3', 'p4'];
    const captains = { red: 'rc', blue: 'bc' };
    let s = draftState(field, captains, [], 'red');
    expect([s.red, s.blue, s.available.length, s.nextPick, s.onClock, s.done]).toEqual([['rc'], ['bc'], 4, 1, 'red', false]);
    s = draftState(field, captains, [{ playerId: 'p1', team: 'red', pickNo: 1 }, { playerId: 'p2', team: 'blue', pickNo: 2 }], 'red');
    expect([s.nextPick, s.onClock, s.available]).toEqual([3, 'blue', ['p3', 'p4']]);
    s = draftState(field, captains, [
      { playerId: 'p1', team: 'red', pickNo: 1 }, { playerId: 'p2', team: 'blue', pickNo: 2 },
      { playerId: 'p3', team: 'blue', pickNo: 3 }, { playerId: 'p4', team: 'red', pickNo: 4 },
    ], 'red');
    expect([s.done, s.onClock, s.red, s.blue]).toEqual([true, null, ['rc', 'p1', 'p4'], ['bc', 'p2', 'p3']]);
  });
});

describe('Ryder Cup lineups', () => {
  const first = ['f1', 'f2', 'f3', 'f4'];
  const second = ['s1', 's2', 's3', 's4'];
  it('tee time 1: the first-pick team sends a pair, then the other team answers with singles; then tee time 2', () => {
    let s = lineupState(first, second, []);
    expect([s.slots, s.slot, s.turn, s.done]).toEqual([2, 1, 'first', false]);
    s = lineupState(first, second, [{ slot: 1, firstA: 'f1', firstB: 'f3', secondA: null, secondB: null }]);
    expect([s.slot, s.turn, s.firstLeft, s.secondLeft]).toEqual([1, 'second', ['f2', 'f4'], second]);
    s = lineupState(first, second, [{ slot: 1, firstA: 'f1', firstB: 'f3', secondA: 's2', secondB: 's4' }]);
    expect([s.slot, s.turn, s.secondLeft]).toEqual([2, 'first', ['s1', 's3']]);
    s = lineupState(first, second, [
      { slot: 1, firstA: 'f1', firstB: 'f3', secondA: 's2', secondB: 's4' },
      { slot: 2, firstA: 'f2', firstB: 'f4', secondA: 's1', secondB: 's3' },
    ]);
    expect([s.done, s.turn, s.slot]).toEqual([true, null, null]);
  });
});

describe('6-6-6 segments', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const row = (g: (number | null)[]) => [...g, ...Array(18 - g.length).fill(null)];
  const lineup = { red: ['r1', 'r2'] as [string, string], blue: ['b1', 'b2'] as [string, string], singles: [['r1', 'b1'], ['r2', 'b2']] as [[string, string], [string, string]] };
  it('best ball 1–6 and alt shot 7–12 take each team’s better ball; singles 13–18 one v one; level after 6 is halved', () => {
    // r1 birdies hole 1 (Red 1 UP), everyone pars the rest of 1–6 -> Red wins best ball 1 UP.
    // 7–12 all pars -> halved. Singles: r1 v b1 b1 birdies 13 -> Blue 1 UP; r2 v b2 all par -> halved.
    const par = Array(18).fill(4);
    const scores = {
      r1: row(par.map((p, i) => (i === 0 ? 3 : p))),
      r2: row(par),
      b1: row(par.map((p, i) => (i === 12 ? 3 : p))),
      b2: row(par),
    };
    const s = ryderSegments(holes, scores, lineup);
    expect(s.segments.map((x) => [x.key, x.winner, x.label])).toEqual([
      ['bestBall', 'red', 'Red wins 1 UP'],
      ['altShot', 'halved', 'Halved'],
      ['singles1', 'blue', 'Blue wins 1 UP'],
      ['singles2', 'halved', 'Halved'],
    ]);
    expect([s.red, s.blue, s.complete]).toEqual([2, 2, true]); // Red 1 + ½ + 0 + ½, Blue 0 + ½ + 1 + ½
  });
  it('decided early (more up than holes left) and live labels', () => {
    // Red wins holes 1-4 of the best ball -> 4&2 after 4 holes; singles not started.
    const scores = { r1: row([3, 3, 3, 3]), r2: row([4, 4, 4, 4]), b1: row([4, 4, 4, 4]), b2: row([4, 4, 4, 4]) };
    const s = ryderSegments(holes, scores, lineup);
    expect([s.segments[0]!.winner, s.segments[0]!.label]).toEqual(['red', 'Red wins 4&2']);
    expect(s.segments[1]!.label).toBe('Not started');
    expect([s.red, s.blue, s.complete]).toEqual([1, 0, false]);
    const live = ryderSegments(holes, { r1: row([3, 4]), r2: row([4, 4]), b1: row([4, 4]), b2: row([4, 4]) }, lineup);
    expect(live.segments[0]!.label).toBe('Red 1 UP thru 2');
  });
  it('a best-ball hole counts once all four have a score; a singles hole once both have', () => {
    const scores = { r1: row([3]), r2: row([]), b1: row([4]), b2: row([4]) };
    expect(ryderSegments(holes, scores, lineup).segments[0]!.thru).toBe(0);
  });
});

describe('Ryder Cup season points', () => {
  const lineup = { red: ['r1', 'r2'] as [string, string], blue: ['b1', 'b2'] as [string, string], singles: [['r1', 'b1'], ['r2', 'b2']] as [[string, string], [string, string]] };
  const seg = (key: 'bestBall' | 'altShot' | 'singles1' | 'singles2', winner: 'red' | 'blue' | 'halved') => ({ key, holes: [1, 6] as [number, number], up: 0, thru: 6, finished: true, winner, label: '' });
  it('pairs share their segment points; singles go to the player; per point plus the winners’ bonus', () => {
    // Red: best ball (both r1, r2: 1 each), alt shot halved (½ each side), r1 wins singles 1, b2 wins singles 2.
    const teeTimes = [{ lineup, segments: [seg('bestBall', 'red'), seg('altShot', 'halved'), seg('singles1', 'red'), seg('singles2', 'blue')] }];
    const pts = Object.fromEntries(ryderAwards(teeTimes, 25, 50, 'red').map((a) => [a.playerId, a.points]));
    // r1: 1 + ½ + 1 = 2.5 -> 62.5 + 50; r2: 1 + ½ = 1.5 -> 37.5 + 50; b1: ½ -> 12.5; b2: ½ + 1 = 1.5 -> 37.5
    expect(pts).toEqual({ r1: 112.5, r2: 87.5, b1: 12.5, b2: 37.5 });
  });
  it('totals over every tee time', () => {
    const teeTimes = [{ lineup, segments: [seg('bestBall', 'red'), seg('altShot', 'halved'), seg('singles1', 'red'), seg('singles2', 'blue')] }];
    expect(ryderTotals(teeTimes)).toEqual({ red: 2.5, blue: 1.5 });
  });
});

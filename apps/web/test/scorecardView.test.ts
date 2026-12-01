import { DEFAULT_STABLEFORD } from '@hgt/scoring';
import { holeStableford } from '@/lib/scorecardView';
import { describe, expect, it } from 'vitest';
import { liveMatch, matchLabel, netOnHole, nextExtraHole, playOrder } from '@/lib/scorecardView';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
const empty = () => Array<number | null>(18).fill(null);

describe('scorecard view helpers', () => {
  it('plays from the start hole', () => {
    expect(playOrder(holes, 10).slice(0, 3)).toEqual([9, 10, 11]);
    expect(playOrder(holes, 10)[9]).toBe(0);
    expect(playOrder(holes, 1)[0]).toBe(0);
  });
  it('net subtracts strokes on the hole', () => {
    expect(netOnHole(5, 10, holes[0]!, 18)).toEqual({ strokes: 1, net: 4 });
    expect(netOnHole(5, 10, holes[10]!, 18)).toEqual({ strokes: 0, net: 5 });
    expect(netOnHole(null, 20, holes[0]!, 18)).toEqual({ strokes: 2, net: null });
  });
  it('names the leader and the winner', () => {
    expect(matchLabel({ up: 2, thru: 5, finished: false, winner: null, label: 'A 2 UP thru 5' }, 'Alex', 'Blake')).toBe('Alex 2 UP thru 5');
    expect(matchLabel({ up: -3, thru: 16, finished: true, winner: 'B', label: '3&2' }, 'Alex', 'Blake')).toBe('Blake wins 3&2');
    expect(matchLabel({ up: 0, thru: 4, finished: false, winner: null, label: 'AS thru 4' }, 'Alex', 'Blake')).toBe('AS thru 4');
  });
  it('uses match strokes (offLow) and the event setting', () => {
    const a = { id: 'a', name: 'Alex', playingHandicap: 10 };
    const b = { id: 'b', name: 'Blake', playingHandicap: 12 };
    const scores = { a: empty(), b: empty() };
    scores.a[0] = 4;
    scores.b[0] = 4; // SI 1: offLow gives Blake 2 strokes -> 1 on SI 1 -> Blake wins the hole
    expect(liveMatch({ players: [a, b], holes, startHole: 1, matchStrokes: 'offLow' }, scores)!.label).toBe('Blake 1 UP thru 1');
    // full: both get a stroke on SI 1 -> halved
    expect(liveMatch({ players: [a, b], holes, startHole: 1, matchStrokes: 'full' }, scores)!.label).toBe('AS thru 1');
    expect(liveMatch({ players: [a], holes, startHole: 1, matchStrokes: 'full' }, scores)).toBeNull();
  });
  it('counts a shotgun start from the start hole', () => {
    const a = { id: 'a', name: 'Alex', playingHandicap: 0 };
    const b = { id: 'b', name: 'Blake', playingHandicap: 0 };
    const scores = { a: empty(), b: empty() };
    scores.a[9] = 3;
    scores.b[9] = 4;
    expect(liveMatch({ players: [a, b], holes, startHole: 10, matchStrokes: 'full' }, scores)!.label).toBe('Alex 1 UP thru 1');
  });
});

describe('extra holes', () => {
  const a = { id: 'a', name: 'Alex', playingHandicap: 0 };
  const b = { id: 'b', name: 'Blake', playingHandicap: 0 };
  const allSquare = () => ({ a: Array<number | null>(18).fill(4), b: Array<number | null>(18).fill(4) });
  const match = { players: [a, b], holes, startHole: 1, matchStrokes: 'full' as const, kind: 'match' as const };

  it('maps extra hole n to tee hole ((n - 1) % 18) + 1', async () => {
    const { holeAt } = await import('@/lib/scorecardView');
    expect(holeAt(holes, 0)).toEqual(holes[0]);
    expect(holeAt(holes, 18)).toEqual({ number: 19, par: 4, strokeIndex: 1 });
    expect(holeAt(holes, 19)).toEqual({ number: 20, par: 4, strokeIndex: 2 });
  });

  it('offers extra hole 19 when all square after 18, then 20 after a halved 19th', async () => {
    const { nextExtraHole } = await import('@/lib/scorecardView');
    const s = allSquare();
    expect(liveMatch(match, s)!.label).toBe('AS thru 18');
    expect(nextExtraHole(match, s, 0)).toBe(19);
    expect(nextExtraHole(match, s, 1)).toBeNull(); // 19 shown, not played yet
    s.a.push(4);
    s.b.push(4);
    expect(nextExtraHole(match, s, 1)).toBe(20);
    expect(nextExtraHole({ ...match, kind: 'stroke' }, allSquare(), 0)).toBeNull();
  });

  it('label shows "A wins on 19th" (with names)', async () => {
    const { nextExtraHole } = await import('@/lib/scorecardView');
    const s = allSquare();
    s.a.push(3);
    s.b.push(4);
    const m = liveMatch(match, s)!;
    expect(m.state.label).toBe('A wins on 19th');
    expect(m.label).toBe('Alex wins on 19th');
    expect(nextExtraHole(match, s, 1)).toBeNull();
  });

  it('a match decided in regulation offers no extra hole', async () => {
    const { nextExtraHole } = await import('@/lib/scorecardView');
    const s = allSquare();
    s.a[17] = 3;
    expect(liveMatch(match, s)!.label).toBe('Alex wins 1 UP');
    expect(nextExtraHole(match, s, 0)).toBeNull();
  });
});

describe('extra holes with a shotgun start', () => {
  it('start hole 10: extra hole 19 plays as tee hole 1 (its stroke index), not hole 10', () => {
    const a = { id: 'a', name: 'Alex', playingHandicap: 1 }; // one stroke, on SI 1 (tee hole 1)
    const b = { id: 'b', name: 'Blake', playingHandicap: 0 };
    const scores = { a: Array<number | null>(19).fill(4), b: Array<number | null>(19).fill(4) };
    scores.a[0] = 5; // tee hole 1 in regulation: 5 - 1 stroke = net half
    const m = liveMatch({ players: [a, b], holes, startHole: 10, matchStrokes: 'full' }, scores)!;
    expect(m.state.label).toBe('A wins on 19th'); // 19th = tee hole 1: Alex's stroke wins it
    expect(m.label).toBe('Alex wins on 19th');
  });
});

describe('Stableford points on the scorecard', () => {
  const h = { number: 1, par: 4, strokeIndex: 1 };
  it('net: a stroke on the hole turns a bogey 5 into a net par (2 points)', () => {
    expect(holeStableford(5, 18, h, 18, 'net', DEFAULT_STABLEFORD)).toBe(2);
    expect(holeStableford(3, 0, h, 18, 'net', DEFAULT_STABLEFORD)).toBe(4);
  });
  it('gross ignores strokes; no score yet = null', () => {
    expect(holeStableford(5, 18, h, 18, 'gross', DEFAULT_STABLEFORD)).toBe(1);
    expect(holeStableford(null, 0, h, 18, 'net', DEFAULT_STABLEFORD)).toBeNull();
  });
});

describe('team (best ball) match', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const players = [
    { id: 'a1', name: 'Tom Smith', playingHandicap: 0 },
    { id: 'a2', name: 'Rick Edwards', playingHandicap: 2 },
    { id: 'b1', name: 'Al Wood', playingHandicap: 0 },
    { id: 'b2', name: 'Bo King', playingHandicap: 0 },
  ];
  const sides = [
    { teamId: 'A', name: 'Smith/Edwards', playerIds: ['a1', 'a2'] },
    { teamId: 'B', name: 'Wood/King', playerIds: ['b1', 'b2'] },
  ];
  const row = (...g: number[]) => [...g, ...Array(18 - g.length).fill(null)];
  const view = { players, holes, startHole: 1, matchStrokes: 'full' as const, sides };

  it('each side’s best net counts; the label names the teams', () => {
    // Hole 1: a2 gross 5 with a stroke (SI 1) = net 4 vs b's 4 -> halved. Hole 2: a1 3 beats 4 -> A 1 UP.
    const m = liveMatch(view, { a1: row(5, 3), a2: row(5, 5), b1: row(4, 4), b2: row(6, 6) });
    expect(m!.state.up).toBe(1);
    expect(m!.label).toBe('Smith/Edwards 1 UP thru 2');
  });
  it('a hole counts once all four players have a score', () => {
    const m = liveMatch(view, { a1: row(3, 3), a2: row(5), b1: row(4, 4), b2: row(4, 4) });
    expect(m!.state.thru).toBe(1);
  });
  it('off the low across all four: the lowest plays off 0', () => {
    // Playing 2, 4, 2, 2 -> off the low 0, 2, 0, 0. Hole 1 (SI 1): a2 gross 5 - 1 = 4 halves b's 4.
    // Full, b1/b2 would get a stroke too (net 3) and win the hole.
    const four = players.map((p, i) => ({ ...p, playingHandicap: [2, 4, 2, 2][i]! }));
    const scores = { a1: row(6), a2: row(5), b1: row(4), b2: row(4) };
    expect(liveMatch({ ...view, players: four, matchStrokes: 'offLow' }, scores)!.state.up).toBe(0);
    expect(liveMatch({ ...view, players: four, matchStrokes: 'full' }, scores)!.state.up).toBe(-1);
  });
});

describe('one-ball team match (scramble / alternate shot)', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const players = ['a1', 'a2', 'b1', 'b2'].map((id) => ({ id, name: id, playingHandicap: 10 }));
  const row = (...g: number[]) => [...g, ...Array(18 - g.length).fill(null)];
  const sides = (ha: number, hb: number) => [
    { teamId: 'A', name: 'Smith/Edwards', playerIds: ['a1', 'a2'], teamHandicap: ha },
    { teamId: 'B', name: 'Wood/King', playerIds: ['b1', 'b2'], teamHandicap: hb },
  ];
  it('the team score sits on its first player; team handicaps off the low', () => {
    // Team A 4, team B 3 on hole 1 (SI 1). Off the low: A 1 stroke (5 vs 4) -> net 3 halves B's 3.
    const v = { players, holes, startHole: 1, matchStrokes: 'offLow' as const, sides: sides(5, 4) };
    expect(liveMatch(v, { a1: row(4), b1: row(3) })!.state).toMatchObject({ up: 0, thru: 1 });
  });
  it('full: each team plays off its own team handicap', () => {
    // A 5 strokes, B 4: on SI 1 both get one -> A net 3, B net 2 -> B 1 UP.
    const v = { players, holes, startHole: 1, matchStrokes: 'full' as const, sides: sides(5, 4) };
    expect(liveMatch(v, { a1: row(4), b1: row(3) })!.label).toBe('Wood/King 1 UP thru 1');
  });
});

describe('pod match (halves allowed)', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const players = [{ id: 'a', name: 'Alex', playingHandicap: 0 }, { id: 'b', name: 'Blake', playingHandicap: 0 }];
  const even = Array(18).fill(4);
  it('all square after 18 is halved, with no extra hole offered', () => {
    const v = { players, holes, startHole: 1, matchStrokes: 'full' as const, allowHalve: true };
    const m = liveMatch(v, { a: even, b: even })!;
    expect([m.state.finished, m.state.winner, m.label]).toEqual([true, 'halved', 'Halved']);
    expect(nextExtraHole({ ...v, kind: 'match' }, { a: even, b: even }, 0)).toBeNull();
  });
  it('a knockout match still goes to extra holes', () => {
    const v = { players, holes, startHole: 1, matchStrokes: 'full' as const };
    expect(liveMatch(v, { a: even, b: even })!.state.finished).toBe(false);
  });
});

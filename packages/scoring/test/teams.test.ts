import { describe, expect, it } from 'vitest';
import { bestBallLeaderboard, shambleLeaderboard, teamAwardPoints } from '../src/teams';
import type { TeeInfo } from '../src/types';

const tee: TeeInfo = {
  rating: 72, slope: 113, par: 72,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
};
const card = (playerId: string, playing: number, gross: (number | null)[]) => ({ playerId, playing, gross: [...gross, ...Array(18 - gross.length).fill(null)] });
const all = (n: number) => Array(18).fill(n);

describe('best ball leaderboard', () => {
  it('1 score per hole: the better score counts; fewest strokes to par first', () => {
    const teams = [{ teamId: 'A', playerIds: ['a1', 'a2'] }, { teamId: 'B', playerIds: ['b1', 'b2'] }];
    const cards = [card('a1', 0, [4, 5, 3]), card('a2', 0, [5, 4, 5]), card('b1', 0, [4, 4, 4]), card('b2', 0, [6, 6, 6])];
    const rows = bestBallLeaderboard(teams, cards, tee, 'gross', 1);
    expect(rows.map((r) => [r.teamId, r.thru, r.toPar, r.position])).toEqual([['A', 3, -1, 1], ['B', 3, 0, 2]]);
    expect(rows[0]!.holeScores.slice(0, 4)).toEqual([4, 4, 3, null]);
  });
  it('2 scores per hole: both best scores add up, par counts twice', () => {
    const teams = [{ teamId: 'A', playerIds: ['a1', 'a2', 'a3'] }];
    const cards = [card('a1', 0, [4]), card('a2', 0, [5]), card('a3', 0, [3])];
    const [row] = bestBallLeaderboard(teams, cards, tee, 'gross', 2);
    expect([row!.holeScores[0], row!.strokes, row!.toPar]).toEqual([7, 7, -1]);
  });
  it('net uses each player’s strokes on the hole', () => {
    // a2 gets a stroke on holes 1-9 (playing 9): gross 5 -> net 4 beats a1's 5
    const [row] = bestBallLeaderboard([{ teamId: 'A', playerIds: ['a1', 'a2'] }], [card('a1', 0, [5]), card('a2', 9, [5])], tee, 'net', 1);
    expect([row!.holeScores[0], row!.toPar]).toEqual([4, 0]);
  });
  it('a hole counts once every player on the team has a score on it', () => {
    const [row] = bestBallLeaderboard([{ teamId: 'A', playerIds: ['a1', 'a2'] }], [card('a1', 0, [4, 3]), card('a2', 0, [4])], tee, 'gross', 1);
    expect([row!.thru, row!.holeScores[1]]).toEqual([1, null]);
  });
  it('ties share a position; teams not started come last', () => {
    const teams = [{ teamId: 'A', playerIds: ['a'] }, { teamId: 'B', playerIds: ['b'] }, { teamId: 'C', playerIds: ['c'] }, { teamId: 'D', playerIds: ['d'] }];
    const cards = [card('a', 0, [4]), card('b', 0, [4]), card('c', 0, [5]), card('d', 0, [])];
    const rows = bestBallLeaderboard(teams, cards, tee, 'gross', 1);
    expect(rows.map((r) => [r.teamId, r.position, r.tied])).toEqual([['A', 1, true], ['B', 1, true], ['C', 3, false], ['D', 4, false]]);
  });
  it('a team with fewer players than the scores that count cannot score', () => {
    const [row] = bestBallLeaderboard([{ teamId: 'A', playerIds: ['a1'] }], [card('a1', 0, all(4))], tee, 'gross', 2);
    expect(row!.thru).toBe(0);
  });
});

describe('team season points', () => {
  const table = [100, 80, 60, 50, 40, 30, 20, 10];
  const members = { A: ['a1', 'a2'], B: ['b1', 'b2'], C: ['c1', 'c2'], D: ['d1', 'd2'] };
  const pts = (rows: { playerId: string; points: number }[]) => Object.fromEntries(rows.map((r) => [r.playerId, r.points]));

  it('average: a team of 2 covers two places; 1st team gets the average of 1st and 2nd', () => {
    const placings = [{ teamId: 'A', position: 1 }, { teamId: 'B', position: 2 }];
    expect(pts(teamAwardPoints(placings, members, table, 'average'))).toEqual({ a1: 90, a2: 90, b1: 55, b2: 55 });
  });
  it('average: two teams tied 2nd share places 3-6', () => {
    const placings = [{ teamId: 'A', position: 1 }, { teamId: 'B', position: 2 }, { teamId: 'C', position: 2 }, { teamId: 'D', position: 4 }];
    const p = pts(teamAwardPoints(placings, members, table, 'average'));
    expect([p.a1, p.b1, p.c2, p.d1]).toEqual([90, 45, 45, 15]);
  });
  it('full: both players get the team place’s points; tied teams share the team places they cover', () => {
    const placings = [{ teamId: 'A', position: 1 }, { teamId: 'B', position: 2 }, { teamId: 'C', position: 2 }, { teamId: 'D', position: 4 }];
    const p = pts(teamAwardPoints(placings, members, table, 'full'));
    expect([p.a1, p.a2, p.b1, p.c2, p.d1]).toEqual([100, 100, 70, 70, 50]);
  });
  it('average: a team a player short covers one place', () => {
    const placings = [{ teamId: 'A', position: 1 }, { teamId: 'S', position: 2 }, { teamId: 'B', position: 3 }];
    const p = pts(teamAwardPoints(placings, { ...members, S: ['s1'] }, table, 'average'));
    expect([p.a1, p.s1, p.b1]).toEqual([90, 60, 45]);
  });
});

describe('shamble leaderboard', () => {
  const T = { albatross: 8, eagle: 6, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 };
  it('1 score per hole: the better Stableford points count; most points first', () => {
    const teams = [{ teamId: 'A', playerIds: ['a1', 'a2'] }, { teamId: 'B', playerIds: ['b1', 'b2'] }];
    // A: hole 1 birdie (4) + par, hole 2 bogey + par (2) -> 6. B: pars and doubles -> 2 + 2 = 4
    const cards = [card('a1', 0, [3, 5]), card('a2', 0, [4, 4]), card('b1', 0, [4, 4]), card('b2', 0, [6, 6])];
    const rows = shambleLeaderboard(teams, cards, tee, 'gross', 1, T);
    expect(rows.map((r) => [r.teamId, r.thru, r.points, r.position])).toEqual([['A', 2, 6, 1], ['B', 2, 4, 2]]);
    expect(rows[0]!.holePoints.slice(0, 3)).toEqual([4, 2, null]);
  });
  it('2 scores per hole: both players’ points add up', () => {
    const [row] = shambleLeaderboard([{ teamId: 'A', playerIds: ['a1', 'a2'] }], [card('a1', 0, [3]), card('a2', 0, [5])], tee, 'gross', 2, T);
    expect(row!.points).toBe(5);
  });
  it('net: points from each player’s net score', () => {
    // a2 plays off 9: a stroke on hole 1, gross 5 -> net 4 = par, 2 points; a1 gross 6 = 0
    const [row] = shambleLeaderboard([{ teamId: 'A', playerIds: ['a1', 'a2'] }], [card('a1', 0, [6]), card('a2', 9, [5])], tee, 'net', 1, T);
    expect(row!.points).toBe(2);
  });
  it('ties share a position; a hole counts once both players have a score', () => {
    const teams = [{ teamId: 'A', playerIds: ['a1', 'a2'] }, { teamId: 'B', playerIds: ['b1'] }];
    const rows = shambleLeaderboard(teams, [card('a1', 0, [4, 4]), card('a2', 0, [4]), card('b1', 0, [4])], tee, 'gross', 1, T);
    expect(rows.map((r) => [r.teamId, r.thru, r.points, r.position, r.tied])).toEqual([['A', 1, 2, 1, true], ['B', 1, 2, 1, true]]);
  });
});

describe('teamAwardPoints: winners share', () => {
  it('the winning team shares 1st and 2nd; the others get their team place in full (Squabbit 2026, Nov 8 doubled: 800, 490 …)', async () => {
    const { teamAwardPoints, pointsTable } = await import('../src');
    const members = { w: ['a', 'b'], x: ['c', 'd'], y: ['e', 'f'], z: ['g', 'h'] };
    const out = teamAwardPoints([{ teamId: 'w', position: 1 }, { teamId: 'x', position: 2 }, { teamId: 'y', position: 2 }, { teamId: 'z', position: 4 }], members, pointsTable(500), 'winners_share');
    expect(Object.fromEntries(out.map((o) => [o.playerId, o.points]))).toEqual({ a: 400, b: 400, c: 245, d: 245, e: 245, f: 245, g: 135, h: 135 });
  });
});

import { describe, expect, it } from 'vitest';
import { teamBoardRows } from '@/lib/teamBoard';
import type { TeeInfo } from '@hgt/scoring';

const tee: TeeInfo = { rating: 72, slope: 113, par: 72, holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })) };
const gross = (...g: number[]) => [...g, ...Array(18 - g.length).fill(null)];
const person = (id: string, name: string, playing: number, opts: { withdrawn?: boolean; signed?: boolean } = {}) => ({
  playerId: id, name, homeClub: null, photoVersion: 0, playing, withdrawn: opts.withdrawn ?? false, signed: opts.signed ?? false,
});

describe('best-ball team rows for the leaderboard', () => {
  const teams = [
    { teamId: 'T1', name: 'Smith/Edwards', playerIds: ['s', 'e'] },
    { teamId: 'T2', name: 'Wood/King', playerIds: ['w', 'k'] },
  ];
  it('one row per team: name, both playing handicaps, team score; best first', () => {
    const people = [person('s', 'Tom Smith', 9, { signed: true }), person('e', 'Rick Edwards', 14, { signed: true }), person('w', 'Al Wood', 0), person('k', 'Bo King', -1)];
    const cards = [{ playerId: 's', playing: 9, gross: gross(4, 4) }, { playerId: 'e', playing: 14, gross: gross(5, 3) }, { playerId: 'w', playing: 0, gross: gross(4, 4) }, { playerId: 'k', playing: -1, gross: gross(4, 4) }];
    const rows = teamBoardRows(teams, people, cards, tee, 'gross', 1);
    expect(rows.map((r) => [r.playerId, r.name, r.handicaps, r.thru, r.toPar, r.gross, r.position, r.signed])).toEqual([
      ['T1', 'Smith/Edwards', '9,14', 2, -1, 7, 1, true],
      ['T2', 'Wood/King', '0,+1', 2, 0, 8, 2, false],
    ]);
    expect(rows[0]!.members.map((m) => m.name)).toEqual(['Tom Smith', 'Rick Edwards']);
  });
  it('a withdrawn player drops out of the team score; a team with everyone out is WD', () => {
    const people = [person('s', 'Tom Smith', 0), person('e', 'Rick Edwards', 0, { withdrawn: true }), person('w', 'Al Wood', 0, { withdrawn: true }), person('k', 'Bo King', 0, { withdrawn: true })];
    const cards = [{ playerId: 's', playing: 0, gross: gross(5) }, { playerId: 'e', playing: 0, gross: gross(3) }];
    const rows = teamBoardRows(teams, people, cards, tee, 'gross', 1);
    expect(rows.map((r) => [r.playerId, r.thru, r.toPar, r.withdrawn])).toEqual([['T1', 1, 1, false], ['T2', 0, 0, true]]);
  });
});

describe('shamble team rows', () => {
  it('ranked by most Stableford points, with the points on each row', () => {
    const teams = [{ teamId: 'T1', name: 'Smith/Edwards', playerIds: ['s', 'e'] }, { teamId: 'T2', name: 'Wood/King', playerIds: ['w', 'k'] }];
    const people = [person('s', 'Tom Smith', 0), person('e', 'Rick Edwards', 0), person('w', 'Al Wood', 0), person('k', 'Bo King', 0)];
    const cards = [{ playerId: 's', playing: 0, gross: gross(5) }, { playerId: 'e', playing: 0, gross: gross(5) }, { playerId: 'w', playing: 0, gross: gross(3) }, { playerId: 'k', playing: 0, gross: gross(6) }];
    const table = { albatross: 8, eagle: 6, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 };
    const rows = teamBoardRows(teams, people, cards, tee, 'gross', 1, table);
    expect(rows.map((r) => [r.playerId, r.points, r.position])).toEqual([['T2', 4, 1], ['T1', 1, 2]]);
  });
});

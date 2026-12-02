import { describe, expect, it } from 'vitest';
import { matchesOf, playoffStart, podsOf } from '@/lib/squabbitMatches';
import { cupAwards, cupEvent, splitNames } from '@/lib/teamCup';
import { teamsFromTable } from '@/lib/squabbitTeams';
import type { SqEvent, SqTable } from '@/lib/squabbitCsv';

const card = (name: string, played = true) => ({ name, tee: 'White', index: 10, format: 'Singles Matchplay', playing: 0, gross: Array.from({ length: 18 }, () => (played ? 4 : null)), values: [] });
const group = (course: string, ...cards: ReturnType<typeof card>[]) => ({ course, date: '2025-03-01', teeTime: null, par: [], si: [], cards });

// Two pods of three (A B C, D E F) over three rounds, then a final A v D.
const table: SqTable = {
  name: 'Matchplay',
  header: ['Player', 'Round 1', 'Round 2', 'Round 3', 'Round 4', 'Total'],
  rows: [
    ['Al A', 'W', 'W', '', 'W', '3'],
    ['Di D', 'W', 'W', '', 'L', '2'],
    ['Bo B', 'L', '', 'W', '', '1'],
    ['Fy F', '', 'L', '', '', '1'],
    ['Cy C', '', 'L', 'L', '', '0'],
    ['Ed E', 'L', '', '', '', '0'],
  ],
};
const ev: SqEvent = {
  title: 'Test Match Play', date: '2025-03-01', players: [], tables: [table],
  rounds: [
    { number: 1, groups: [group('Course 1', card('Al A'), card('Bo B'), card('Di D'), card('Ed E'))] },
    { number: 2, groups: [group('Course 2', card('Al A'), card('Cy C')), group('Course 3', card('Di D'), card('Fy F'))] },
    { number: 3, groups: [group('Course 1', card('Bo B'), card('Cy C')), group('Course 4', card('Ed E', false), card('Fy F', false))] },
    { number: 4, groups: [group('Final Course', card('Al A'), card('Di D'))] },
  ],
};

describe('Squabbit match play', () => {
  it('pairs the cards of a group in order, reads winners, a forfeit, pods and the playoffs', () => {
    const ms = matchesOf(ev, table);
    expect(ms.map((m) => `${m.round} ${m.a}-${m.b} ${m.winner ?? (m.halved ? 'AS' : '?')}${m.forfeit ? ' ff' : ''} ${m.stage}${m.pod ?? ''}`)).toEqual([
      '1 Al A-Bo B a pod1', '1 Di D-Ed E a pod2',
      '2 Al A-Cy C a pod1', '2 Di D-Fy F a pod2',
      '3 Bo B-Cy C a pod1',
      // Both cards blank and no W/L in the table: Fy F's total has the point the results do not show.
      '3 Ed E-Fy F b ff pod2',
      '4 Al A-Di D a playoff',
    ]);
    expect(ms.at(-1)!.course).toBe('Final Course');
  });

  it('a player with a result but no card is paired with the one left over (forfeit)', () => {
    const t: SqTable = { ...table, header: ['Player', 'Round 1', 'Total'], rows: [['Al A', 'W', '1'], ['Bo B', 'L', '0'], ['Cy C', 'W', '1'], ['Di D', 'L', '0'], ['Ed E', 'W', '1']] };
    const e: SqEvent = { ...ev, tables: [t], rounds: [{ number: 1, groups: [group('C', card('Al A'), card('Bo B'), card('Cy C'))] }] };
    const ms = matchesOf(e, t);
    expect(ms.map((m) => [m.a, m.b, m.winner, m.forfeit])).toEqual([['Al A', 'Bo B', 'a', false], ['Cy C', 'Di D', 'a', true]]);
  });

  it('no playoffs when everyone plays every round; one pod is no pods', () => {
    expect(playoffStart([{ round: 1, a: 'a', b: 'b', winner: 'a' }], 1)).toBe(2);
    expect(podsOf([{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }]).size).toBe(0);
  });
});

describe('team cup sheets', () => {
  it('names split on commas and lines, each once', () => {
    expect(splitNames('Shannon Hagarty, Adam  Kim\nJessie Mitchell;adam kim')).toEqual(['Shannon Hagarty', 'Adam Kim', 'Jessie Mitchell']);
  });
  it('a sheet reads as a two-team table; the winners get 150, the losers 50; a tie shares', () => {
    const e = cupEvent({ title: ' Hackers Cup ', date: '2024-10-05', teams: [{ name: 'Blue', score: 10.5, players: 'A One, B Two' }, { name: 'Red', score: 9.5, players: 'C Three\nD Four' }] });
    expect(e.title).toBe('Hackers Cup');
    const teams = teamsFromTable(e.tables[0]!);
    expect(teams.map((t) => [t.name, t.total, t.members])).toEqual([['Blue', '10.5', ['A One', 'B Two']], ['Red', '9.5', ['C Three', 'D Four']]]);
    const withScore = (a: number | null, b: number | null) => teams.map((t, i) => ({ ...t, score: i === 0 ? a : b }));
    expect(cupAwards(withScore(9.5, 10.5), 150, 50).map((x) => x.points)).toEqual([50, 50, 150, 150]);
    expect(cupAwards(withScore(10, 10), 150, 50).map((x) => x.points)).toEqual([100, 100, 100, 100]);
    expect(cupAwards(withScore(null, null), 150, 50).map((x) => x.points)).toEqual([150, 150, 50, 50]); // first listed won
  });
});

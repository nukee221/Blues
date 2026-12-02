import { describe, expect, it } from 'vitest';
import { cardRule, individualPlacings, tablePlacings, teamsFromTable, withoutGuests } from '@/lib/squabbitTeams';
import type { SqEvent } from '@/lib/squabbitCsv';

const PAR = Array(18).fill(4);
const SI = Array.from({ length: 18 }, (_, i) => i + 1);
const ev = (cards: { gross: number[]; playing: number; values: string[] }[]): SqEvent => ({
  title: 't', date: null, players: [], tables: [],
  rounds: [{ number: 1, groups: [{ course: 'c', date: null, teeTime: null, par: PAR, si: SI, cards: cards.map((c, i) => ({ name: `p${i}`, tee: 'W', index: null, format: 'X', ...c })) }] }],
});

describe('Squabbit team tables', () => {
  const t = { name: 'Best Ball', header: ['Team', 'Player', 'Round 1', 'Total'], rows: [
    ['Aces', '', '-5', '-5'], ['', 'A1', '', ''], ['', 'A2', '', ''],
    ['Birdies', '', '-3', '-3'], ['', 'B1', '', ''], ['', 'B2', '', ''],
    ['Cards', '', '-3', '-3'], ['', 'C1', '', ''], ['', 'C2', '', ''],
    ['No Show', '', '', ''], ['', 'N1', '', ''],
  ] };
  it('reads teams with their players, places in Squabbit order with ties; a team with no total has no place', () => {
    const teams = teamsFromTable(t);
    expect(teams.map((x) => [x.name, x.members])).toEqual([['Aces', ['A1', 'A2']], ['Birdies', ['B1', 'B2']], ['Cards', ['C1', 'C2']], ['No Show', ['N1']]]);
    expect(tablePlacings(teams).map((x) => [x.name, x.position, x.tied])).toEqual([['Aces', 1, false], ['Birdies', 2, true], ['Cards', 2, true]]);
  });
  it('individual table: Squabbit order, equal totals share, no total = no place', () => {
    const p = individualPlacings({ name: 'Strokeplay', header: [], rows: [['A', '-2', '-2'], ['B', 'E', 'E'], ['C', 'E', 'E'], ['D', '+3', '+3'], ['E', '', '']] });
    expect(p).toEqual([{ name: 'A', position: 1 }, { name: 'B', position: 2 }, { name: 'C', position: 2 }, { name: 'D', position: 4 }]);
  });
  it('guests take no places: the players behind move up', () => {
    const p = withoutGuests([{ id: 'a', position: 1 }, { id: 'g', position: 2 }, { id: 'b', position: 3 }, { id: 'c', position: 3 }], (x) => x.id === 'g');
    expect(p.map((x) => [x.id, x.position])).toEqual([['a', 1], ['b', 2], ['c', 2]]);
  });
});

describe('how the cards were scored', () => {
  it('net strokes to par', () => {
    // playing 18: a stroke on every hole; gross 5 = net par
    expect(cardRule(ev([{ gross: Array(18).fill(5), playing: 18, values: Array(18).fill('E') }]))).toEqual({ kind: 'strokes', mode: 'net' });
  });
  it('gross strokes when nobody got strokes', () => {
    expect(cardRule(ev([{ gross: Array(18).fill(5), playing: 0, values: Array(18).fill('+1') }]))).toEqual({ kind: 'strokes', mode: 'gross' });
  });
  it('points: the table is read from the cards (birdie 2, par 1, bogey 0, double −2); unseen worse = double', () => {
    const gross = [3, 4, 5, 6, ...Array(14).fill(4)];
    const r = cardRule(ev([{ gross, playing: 0, values: ['2', '1', '0', '-2', ...Array(14).fill('1')] }]));
    expect(r).toEqual({ kind: 'points', mode: 'gross', table: { albatross: 8, eagle: 6, birdie: 2, par: 1, bogey: 0, double: -2, worse: -2 } });
  });
  it('one odd card does not hide the rule', () => {
    const good = { gross: Array(18).fill(5), playing: 18, values: Array(18).fill('E') };
    const odd = { gross: Array(18).fill(5), playing: 0, values: Array(18).fill('E') };
    expect(cardRule(ev([good, good, good, good, good, good, good, good, good, good, good, good, good, good, good, good, good, good, good, odd]))).toEqual({ kind: 'strokes', mode: 'net' });
  });
});

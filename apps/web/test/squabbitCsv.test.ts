import { describe, expect, it } from 'vitest';
import { detectHandicapMode, parseCsv, parseSqDate, parseSquabbit, toParValue } from '@/lib/squabbitCsv';
import { suggestPlayer } from '@/lib/nameMatch';

const holes = (a: number[]) => [...a.slice(0, 9), a.slice(0, 9).reduce((x, y) => x + y, 0), ...a.slice(9), a.slice(9).reduce((x, y) => x + y, 0), a.reduce((x, y) => x + y, 0)].join(',');
const PAR = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const sample = [
  '',
  'Test Open,Apr 25  2026',
  '',
  'Players',
  'Name,Handicap,Role',
  'Alpha One,10.4,Player',
  'Bravo Two,Not set,Player',
  '',
  'Strokeplay',
  'Player,Round 1,Total',
  'Alpha One,-1,-1',
  '',
  '',
  'Round 1',
  '',
  '',
  'Test Course,Apr 25  2026 9:12 AM',
  ',,Handicap,Hole 1,Hole 2,Hole 3,Hole 4,Hole 5,Hole 6,Hole 7,Hole 8,Hole 9,Out,Hole 10,Hole 11,Hole 12,Hole 13,Hole 14,Hole 15,Hole 16,Hole 17,Hole 18,In,Total',
  `S.I.,,,${SI.slice(0, 9).join(',')},,${SI.slice(9).join(',')},`,
  `Par,,,${holes(PAR)}`,
  `Alpha One,White tee,10.4,${holes(PAR.map((p, i) => (i === 0 ? p + 1 : p)))}`,
  `,Stroke,10.0,E,${Array(8).fill('E').join(',')},E,${Array(9).fill('E').join(',')},E,E`,
  ',Putts,,2,2,2,2,2,2,2,2,2,18,2,2,2,2,2,2,2,2,2,18,36',
  `Bravo Two,White tee,Not set,${holes(PAR)}`,
  `,Stroke,,${Array(9).fill('E').join(',')},E,${Array(9).fill('E').join(',')},E,E`,
  '',
].join('\n');

describe('Squabbit export reader', () => {
  it('reads the title, date, players, result tables and cards', () => {
    const ev = parseSquabbit(sample);
    expect([ev.title, ev.date]).toEqual(['Test Open', '2026-04-25']);
    expect(ev.players).toEqual([{ name: 'Alpha One', index: 10.4 }, { name: 'Bravo Two', index: null }]);
    expect(ev.tables.map((t) => t.name)).toEqual(['Strokeplay']);
    const g = ev.rounds[0]!.groups[0]!;
    expect([g.course, g.date, g.teeTime, g.par[3], g.si[9]]).toEqual(['Test Course', '2026-04-25', '09:12', 5, 2]);
    const a = g.cards[0]!;
    expect([a.name, a.tee, a.index, a.format, a.playing, a.gross[0], a.gross[17]]).toEqual(['Alpha One', 'White', 10.4, 'Stroke', 10, 5, 4]);
    expect(g.cards[1]!.index).toBeNull();
  });
  it('net when a Stroke value is not gross minus par', () => {
    expect(detectHandicapMode(parseSquabbit(sample))).toBe('net'); // Alpha bogeyed hole 1 but shows E
  });
  it('dates, values and quoted fields', () => {
    expect(parseSqDate('Jun 30  2024 3:15 PM')).toEqual({ date: '2024-06-30', time: '15:15' });
    expect(parseSqDate('Aug 30  2025 12:05 AM').time).toBe('00:05');
    expect([toParValue('E'), toParValue('+3'), toParValue('-2'), toParValue(''), toParValue('P')]).toEqual([0, 3, -2, null, null]);
    expect(parseCsv('a,"b, c",d\r\n"x ""y""",z')).toEqual([['a', 'b, c', 'd'], ['x "y"', 'z']]);
  });
});

describe('name suggestions', () => {
  const roster = [{ id: '1', name: 'Terry Gaspich' }, { id: '2', name: 'Zach Gruman' }, { id: '3', name: 'Joshua Faint' }, { id: '4', name: 'Tim Smith' }, { id: '5', name: 'Timothy Smith' }];
  it('exact, "First L", nickname with the same last name', () => {
    expect(suggestPlayer('terry gaspich', roster)?.id).toBe('1');
    expect(suggestPlayer('Terry G', roster)?.id).toBe('1');
    expect(suggestPlayer('Zachary Gruman', roster)?.id).toBe('2');
    expect(suggestPlayer('Josh Faint', roster)?.id).toBe('3');
  });
  it('no guess when it is not clear', () => {
    expect(suggestPlayer('Timothy Smith', roster)?.id).toBe('5');
    expect(suggestPlayer('Tim S', roster)?.id).toBe('4'); // only one Tim
    expect(suggestPlayer('T Smith', roster)).toBeNull(); // two Smiths
    expect(suggestPlayer('Nobody Here', roster)).toBeNull();
  });
});

import { sameFirstName } from '@/lib/nameMatch';
describe('nicknames', () => {
  it('Dave is David, Mike is Michael, Tim is Timothy; different people stay apart', () => {
    const roster = [{ id: 'd', name: 'Dave Edwards' }, { id: 'm', name: 'Michael Morgana' }, { id: 't', name: 'Timothy Smith' }, { id: 'j', name: 'Jeremy Smith' }];
    expect(suggestPlayer('David Edwards', roster)?.id).toBe('d');
    expect(suggestPlayer('Mike Morgana', roster)?.id).toBe('m');
    expect(suggestPlayer('Tim Smith', roster)?.id).toBe('t');
    expect(suggestPlayer('Kahari Smith', roster)).toBeNull();
    expect(sameFirstName('dave', 'david')).toBe(true);
    expect(sameFirstName('dave', 'dan')).toBe(false);
  });
});

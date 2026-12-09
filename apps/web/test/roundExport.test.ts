import { describe, expect, it } from 'vitest';
import { EMPTY_STATS } from '@/lib/golfStats';
import { fileName, roundText, roundsText, statWords, toCsv, totals, type ExportRound } from '@/lib/roundExport';

const holes = [
  { number: 1, par: 4, strokeIndex: 5, yards: 380 },
  { number: 2, par: 3, strokeIndex: 17, yards: 160 },
  { number: 3, par: 5, strokeIndex: 1, yards: null },
];
const round: ExportRound = {
  date: '2026-12-08', course: 'Cherokee Ridge', tee: 'Blue', rating: 71.8, slope: 140, kind: 'Everyday round', weather: '52°F, wind 8 mph NW',
  holes,
  players: [
    {
      name: 'Stephen', me: true, courseHandicap: 12, gross: [5, 3, 6],
      stats: [
        { ...EMPTY_STATS, teeClub: 'D', fairway: 'left', green: 'short', putts: 2, firstPutt: 30, madePutt: 3, penalties: 1, penaltyTypes: ['ob'] },
        { ...EMPTY_STATS, fairway: 'hit', green: 'hit', putts: 1, firstPutt: 12 },
        null,
      ],
    },
    { name: 'Terry, "Ace"', me: false, courseHandicap: 3, gross: [4, null, 5] },
  ],
};

describe('round export', () => {
  it('hole words: club, misses, putts, penalties; no fairway on a par 3', () => {
    expect(statWords(round.players[0]!.stats![0], 4)).toEqual(['tee: Driver', 'fairway missed left', 'green missed short', '2 putts', 'first putt 30 ft', 'holed from 3 ft', '1 penalty (Out of bounds)']);
    expect(statWords(round.players[0]!.stats![1], 3)).toEqual(['green in regulation', '1 putt', 'first putt 12 ft']);
  });
  it('totals', () => {
    expect(totals(round.players[0]!, holes)).toMatchObject({ holes: 3, gross: 14, par: 12, toPar: 2, putts: 3, fairways: '0/1', greens: '1/2', penalties: 1 });
    expect(totals(round.players[1]!, holes)).toMatchObject({ holes: 2, gross: 9, par: 9, toPar: 0, putts: null });
  });
  it('text reads like a scorecard', () => {
    const t = roundText(round);
    expect(t).toContain('Golf round: Cherokee Ridge, Blue tees');
    expect(t).toContain('course rating 71.8 · slope 140 · par 12 · 3 holes');
    expect(t).toContain('Weather: 52°F, wind 8 mph NW');
    expect(t).toContain('Stephen (me), course handicap 12');
    expect(t).toContain('Hole 1 · par 4 · 380 yds · SI 5: 5 (+1) · tee: Driver');
    expect(t).toContain('Hole 3 · par 5 · SI 1: 6 (+1)');
    expect(t).toContain('Total 14 (+2) over 3 holes · 3 putts · fairways 0/1 · greens in regulation 1/2 · 1 penalty strokes');
    expect(t).toContain('Hole 2 · par 3 · 160 yds · SI 17: not played');
  });
  it('CSV: a row per player per hole played; quotes and formula-looking text made safe', () => {
    const lines = toCsv([round]).trim().split('\r\n');
    expect(lines[0]).toMatch(/^date,course,tee,round,rating,slope,player,/);
    expect(lines).toHaveLength(1 + 3 + 2);
    expect(lines[1]).toBe('2026-12-08,Cherokee Ridge,Blue,Everyday round,71.8,140,Stephen,12,1,4,380,5,5,1,Driver,left,,short,,,2,30,3,1,Out of bounds');
    expect(lines[4]).toContain('"Terry, ""Ace"""');
    const evil = toCsv([{ ...round, course: '=HYPERLINK("x")' }]);
    expect(evil).toContain(`"'=HYPERLINK(""x"")"`);
    const birdie = { ...round, players: [{ ...round.players[1]!, gross: [3, null, null] }] };
    expect(toCsv([birdie])).toContain(',1,4,380,5,3,-1,'); // a birdie stays a number
  });
  it('many rounds: a line each, then each in full', () => {
    const t = roundsText([round, { ...round, date: '2026-12-01' }], ['Player: Stephen']);
    expect(t.split('\n').slice(0, 5)).toEqual(['My golf rounds: 2', 'Player: Stephen', '', '2026-12-08 · Cherokee Ridge (Blue) · Everyday round · 14 (+2) over 3 · 3 putts', '2026-12-01 · Cherokee Ridge (Blue) · Everyday round · 14 (+2) over 3 · 3 putts']);
    expect(t.match(/Golf round: /g)).toHaveLength(2);
  });
  it('file name', () => {
    expect(fileName('2026-12-08', 'Goose Pond – Lake Course', 'csv')).toBe('round-2026-12-08-goose-pond-lake-course.csv');
  });
});

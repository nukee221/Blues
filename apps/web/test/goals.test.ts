import { describe, expect, it } from 'vitest';
import { fmt, goalRounds, goalTitle, met, progress, reading, statusOf, suggestions } from '@/lib/goals';
import { EMPTY_STATS, type HoleStats, type StatRound } from '@/lib/golfStats';

const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
const holes = PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: i + 1 }));
const r = (key: string, date: string, over: number, o: Partial<StatRound> & { st?: Partial<HoleStats> } = {}): StatRound => ({
  key, date, label: key, everyday: true, holes, gross: PARS.map((p, i) => p + (i < over ? 1 : 0)),
  stats: o.st ? PARS.map(() => ({ ...EMPTY_STATS, ...o.st })) : undefined, ...o,
});

describe('goals', () => {
  it('titles and formats', () => {
    expect(goalTitle('break', 85)).toBe('Break 85');
    expect(goalTitle('average', 86)).toBe('Average 86 or better');
    expect(goalTitle('fairways', 50)).toBe('Hit 50% of fairways');
    expect(goalTitle('putts', 32)).toBe('32 putts a round or fewer');
    expect(goalTitle('threeputts', 1.5)).toBe('1.5 three-putts a round or fewer');
    expect(fmt('handicap', 13)).toBe('13.0');
    expect(fmt('handicap', -1.2)).toBe('+1.2');
  });

  it('judges over the last N rounds or this season, practice only when asked', () => {
    const rounds = [r('a', '2025-12-01', 0), r('b', '2026-03-01', 0), r('c', '2026-04-01', 0, { practice: true }), r('d', '2026-05-01', 0)];
    const g = { kind: 'average' as const, measure: '5' as const, practice: false, createdAt: '2026-01-01T00:00:00Z' };
    expect(goalRounds(rounds, g, '2026-06-01').map((x) => x.key)).toEqual(['d', 'b', 'a']);
    expect(goalRounds(rounds, { ...g, practice: true }, '2026-06-01').map((x) => x.key)).toEqual(['d', 'c', 'b', 'a']);
    expect(goalRounds(rounds, { ...g, measure: 'season' }, '2026-06-01').map((x) => x.key)).toEqual(['d', 'b']);
    expect(goalRounds(rounds, { ...g, measure: '10', kind: 'break', createdAt: '2026-04-15T10:00:00Z' }, '2026-06-01').map((x) => x.key)).toEqual(['d']);
    // Set at 8 pm Central on May 1 (May 2 in UTC): that evening's round counts.
    expect(goalRounds(rounds, { ...g, kind: 'break', createdAt: '2026-05-02T01:00:00Z' }, '2026-06-01').map((x) => x.key)).toEqual(['d']);
  });

  it('readings: average, break, and stat goals', () => {
    const rs = [r('n', '2026-05-03', 9), r('m', '2026-05-02', 15), r('l', '2026-05-01', 12)]; // 81, 87, 84
    expect(reading('average', rs, null)).toEqual({ value: 84, rounds: 3, enough: true, round: 'n' });
    expect(reading('break', rs, null)).toMatchObject({ value: 81, round: 'n' });
    expect(reading('average', rs.slice(0, 2), null).enough).toBe(true); // asked for 2, got 2
    expect(reading('handicap', rs, 12.4)).toMatchObject({ value: 12.4, enough: true });
    const putts = [r('p', '2026-05-03', 0, { st: { putts: 2, fairway: 'hit', penalties: 0, upDown: null } }), r('q', '2026-05-02', 0, { st: { putts: 1, fairway: 'left', penalties: 0 } }), r('s', '2026-05-01', 0, { st: { putts: 3, fairway: 'hit', penalties: 1 } })];
    expect(reading('putts', putts, null)).toEqual({ value: 36, rounds: 3, enough: true, round: 'p' });
    expect(reading('fairways', putts, null).value).toBe(67);
    expect(reading('threeputts', putts, null).value).toBe(6);
    expect(reading('penalties', putts, null).value).toBe(6);
    expect(reading('updown', putts, null)).toMatchObject({ value: null, enough: false });
    expect(reading('putts', putts.slice(0, 2), null).enough).toBe(true);
    expect(reading('putts', [...putts.slice(0, 2), r('t', '2026-04-01', 0)], null).enough).toBe(false); // 2 of 3 had putts
  });

  it('met, progress and status', () => {
    expect(met('break', 85, 85)).toBe(false);
    expect(met('break', 84, 85)).toBe(true);
    expect(met('average', 86, 86)).toBe(true);
    expect(met('fairways', 49, 50)).toBe(false);
    expect(met('fairways', 50, 50)).toBe(true);
    expect(met('putts', null, 30)).toBe(false);
    expect(progress('putts', 36, 34, 32)).toBe(0.5);
    expect(progress('fairways', 30, 40, 50)).toBe(0.5);
    expect(progress('fairways', 30, 25, 50)).toBe(0);
    expect(progress('fairways', 30, 55, 50)).toBe(1);
    expect(progress('putts', null, 34, 32)).toBe(0);
    expect(statusOf({ achievedAt: null, deadline: '2026-05-01' }, '2026-06-01')).toBe('missed');
    expect(statusOf({ achievedAt: '2026-04-01T00:00:00Z', deadline: '2026-05-01' }, '2026-06-01')).toBe('reached');
    expect(statusOf({ achievedAt: null, deadline: null }, '2026-06-01')).toBe('active');
  });

  it('suggests a step better than now, skipping goals I already have', () => {
    const now = { break: 87, average: 91.4, putts: 34.2, greens: 22, fairways: 38, updown: 30, threeputts: 2.1, penalties: 2.4, handicap: 15.2 };
    expect(suggestions(now, [], 20).map((s) => [s.kind, s.target])).toEqual([
      ['break', 85], ['average', 89], ['putts', 32], ['greens', 30], ['fairways', 50], ['updown', 40], ['threeputts', 1.5], ['penalties', 1.5], ['handicap', 13],
    ]);
    expect(suggestions(now, ['break', 'average'])[0]).toEqual({ kind: 'putts', target: 32, title: '32 putts a round or fewer', why: 'You average 34.2 putts' });
    expect(suggestions({ break: 85 }, [])[0]!.target).toBe(85);
    expect(suggestions({}, [])).toEqual([]);
  });
});

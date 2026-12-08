import { describe, expect, it } from 'vitest';
import { EMPTY_STATS, gir, penaltyText, golfStats, type HoleStats, type StatRound } from '@/lib/golfStats';

const PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]; // par 72
const holes = PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: i + 1 }));
const r = (key: string, date: string, gross: number[], stats?: (HoleStats | null)[]): StatRound => ({ key, date, label: key, everyday: !!stats, holes, gross, stats });

describe('golf stats', () => {
  it('penalty text for the scorecard', () => {
    expect(penaltyText(null)).toBeNull();
    expect(penaltyText({ penalties: 0, penaltyTypes: null })).toBeNull();
    expect(penaltyText({ penalties: 1, penaltyTypes: null })).toBe('1 penalty');
    expect(penaltyText({ penalties: 2, penaltyTypes: ['ob', 'water'] })).toBe('2 penalties: OB, Water');
  });
  it('green in regulation', () => {
    expect(gir(4, 4, 2)).toBe(true);
    expect(gir(5, 4, 2)).toBe(false);
    expect(gir(3, 3, 2)).toBe(true);
    expect(gir(4, 4, null)).toBeNull();
  });

  it('scoring from rounds without stats', () => {
    const allPar = r('a', '2026-11-01', PARS);
    const bogeys = r('b', '2026-11-02', PARS.map((p, i) => (i === 0 ? p - 1 : i === 1 ? p - 2 : p + 1)));
    const s = golfStats([allPar, bogeys]);
    expect(s.rounds).toBe(2);
    expect(s.avg18).toBe((72 + 72 - 3 + 16) / 2);
    expect(s.perRound.pars).toBe(9); // 18 pars over 36 holes
    expect(s.perRound.birdies).toBe(0.5);
    expect(s.perRound.eagles).toBe(0.5);
    expect(s.byPar[3]).toBe(3.5);
    expect(s.statRounds).toBe(0);
    expect(s.puttsPerRound).toBeNull();
    expect(s.lines[0]!.key).toBe('b'); // newest first
  });

  it('putts, fairways, greens, penalties, sand saves, scrambling', () => {
    const stats: HoleStats[] = holes.map((h, i) => ({
      ...EMPTY_STATS,
      putts: i === 0 ? 3 : 2,
      fairway: h.par === 3 ? null : i % 2 ? 'hit' : 'left',
      penalties: i === 5 ? 1 : 0,
      sand: i === 2 ? true : null,
      upDown: i === 2 ? true : i === 0 ? false : null,
    }));
    // Hole 1: 5 with 3 putts (on in 2: GIR, 3-putt). Hole 3 (par 3): 3 with 1 putt after the bunker (missed GIR, saved).
    const gross = PARS.map((p, i) => (i === 0 ? 5 : p));
    stats[2] = { ...stats[2]!, putts: 1 };
    const s = golfStats([r('e', '2026-11-05', gross, stats)]);
    expect(s.statRounds).toBe(1);
    expect(s.puttsPerRound).toBe(36);
    expect(s.threePuttPct).toBe(6); // 1 of 18
    expect(s.firPct).toBe(50); // 7 hit of 14 par 4/5 holes (odd index)
    expect(s.missLeftPct).toBe(50);
    expect(s.girPct).toBe(94); // 17 of 18
    expect(s.penaltiesPerRound).toBe(1);
    expect(s.sandSaves).toEqual({ made: 1, tries: 1 });
    expect(s.scrambling).toEqual({ made: 1, tries: 1 });
    expect(s.lines[0]).toMatchObject({ gross: 73, toPar: 1, putts: 36, girPct: 94 });
  });

  it('trend: last 5 rounds against the ones before', () => {
    const rs = Array.from({ length: 8 }, (_, i) => r(`r${i}`, `2026-10-0${i + 1}`, PARS.map((p) => p + (i < 3 ? 1 : 0))));
    const s = golfStats(rs);
    expect(s.trend.recent).toBe(0); // the 5 newest are level par
    expect(s.trend.before).toBe(18);
  });
});

describe('full stats (0077)', () => {
  const holes = [
    { number: 1, par: 4, strokeIndex: 1 },
    { number: 2, par: 3, strokeIndex: 2 },
    { number: 3, par: 5, strokeIndex: 3 },
    { number: 4, par: 4, strokeIndex: 4 },
  ];
  const st = (x: Partial<HoleStats>): HoleStats => ({ ...EMPTY_STATS, ...x });
  const r: StatRound = {
    key: 'everyday:1', date: '2026-12-01', label: 'Cherokee', everyday: true, holes, gross: [4, 4, 5, 6],
    stats: [
      st({ putts: 2, firstPutt: 25, fairway: 'short', green: 'hit' }),
      st({ putts: 1, firstPutt: 8, green: 'short', sand: true, upDown: true }),
      st({ putts: 1, firstPutt: 12, madePutt: 12, fairway: 'long', fairwayBunker: true }),
      st({ putts: 3, firstPutt: 40, green: 'left', penaltyTypes: ['ob', 'water'], penalties: 2 }),
    ],
  };
  const s = golfStats([r]);
  it('misses short and long, green misses, penalties by type, bunkers', () => {
    expect([s.missShortPct, s.missLongPct]).toEqual([50, 50]);
    expect(s.greenMiss).toEqual({ left: 50, right: 0, short: 50, long: 0, holes: 2 });
    expect(s.penaltyTypes).toMatchObject({ ob: 1, water: 1, lost: 0 });
    expect([s.fairwayBunkers, s.greensideBunkers]).toEqual([1, 1]);
  });
  it('greens tapped count over putts; first putt lengths and putts made', () => {
    // Hole 1 tapped hit; hole 2 tapped short; hole 3 from putts (5 − 1 = 4 > 3: missed); hole 4 tapped left.
    expect(s.girPct).toBe(25);
    expect(s.firstPuttAvg).toBe(21.3);
    expect(s.byFirstPutt.filter((x) => x.holes).map((x) => [x.label, x.onePuttPct])).toEqual([['6–10 ft', 100], ['10–20 ft', 100], ['20–30 ft', 0], ['30+ ft', 0]]);
    expect([s.madePuttAvg, s.longestMade]).toEqual([10, 12]);
  });
});

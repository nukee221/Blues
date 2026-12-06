import { describe, expect, it } from 'vitest';
import { adjustedGross, bestOf, expectedNine, leagueHandicap, type HcpRound } from '@/lib/leagueHandicap';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
const tee = { rating: 72, slope: 113, par: 72, holeCount: 18 };
let n = 0;
/** An 18-hole round where every hole is `each` (or the scores given). */
const round = (date: string, each: number | number[], hs = holes): HcpRound => ({
  key: `r${++n}`, date, order: n, label: 'Test', holes: hs, gross: Array.isArray(each) ? each : hs.map(() => each), tee,
});

describe('league handicap', () => {
  it('WHS table for fewer than 20', () => {
    expect(bestOf(2)).toBeNull();
    expect(bestOf(3)).toEqual({ count: 1, adjust: -2 });
    expect(bestOf(6)).toEqual({ count: 2, adjust: -1 });
    expect(bestOf(12)).toEqual({ count: 4, adjust: 0 });
    expect(bestOf(20)).toEqual({ count: 8, adjust: 0 });
    expect(bestOf(25)).toEqual({ count: 8, adjust: 0 });
  });

  it('needs 3 rounds', () => {
    const r = leagueHandicap([round('2026-01-01', 5), round('2026-01-02', 5)]);
    expect(r.value).toBeNull();
    expect(r.differentials).toHaveLength(2);
    expect(r.differentials[0]!.value).toBe(18); // 90 − 72
  });

  it('3 rounds: lowest minus 2', () => {
    const r = leagueHandicap([round('2026-01-01', 5), round('2026-01-02', 5), round('2026-01-03', 5)]);
    expect(r.value).toBe(16);
    expect(r.usedCount).toBe(1);
  });

  it('uses slope and rating', () => {
    const t = { rating: 70.1, slope: 130, par: 72, holeCount: 18 };
    const r = leagueHandicap([1, 2, 3, 4, 5].map((d) => ({ ...round(`2026-01-0${d}`, 5), tee: t })));
    expect(r.value).toBe(17.3); // (90 − 70.1) × 113 / 130 = 17.297
  });

  it('best 8 of the last 20', () => {
    const rs = Array.from({ length: 25 }, (_, i) => round(`2026-02-${String(i + 1).padStart(2, '0')}`, i < 5 ? 4 : 5));
    // the five 72s are older than the last 20, so they do not count
    const r = leagueHandicap(rs);
    expect(r.differentials).toHaveLength(20);
    expect(r.value).toBe(18);
    expect(r.counted).toBe(25);
    expect(r.usedCount).toBe(8);
  });

  it('caps a hole at par + 5 before a handicap, net double bogey after', () => {
    const blowup = holes.map((h) => (h.number === 1 ? 12 : 4));
    expect(adjustedGross(round('2026-01-01', blowup), null)).toBe(72 - 4 + 9);
    // handicap 18 on a 113/72/72 tee: a stroke a hole, cap = par + 3
    expect(adjustedGross(round('2026-01-01', blowup), 18)).toBe(72 - 4 + 7);
  });

  it('two 9-hole rounds before a handicap make one', () => {
    const front = holes.slice(0, 9);
    const r = leagueHandicap([round('2026-01-01', 5, front), round('2026-01-02', 5, front)]);
    expect(r.differentials).toHaveLength(1);
    expect(r.differentials[0]!.value).toBe(18); // 2 × (45 − 36)
    expect(r.differentials[0]!.nine).toBe(true);
  });

  it('a 9-hole round with a handicap adds the expected 9', () => {
    const rs = [round('2026-01-01', 5), round('2026-01-02', 5), round('2026-01-03', 5)];
    const r = leagueHandicap([...rs, round('2026-01-04', 5, holes.slice(9))]);
    // handicap 16 at the time; 45 is within net double bogey; 9 + 0.52 × 16 + 1.2 = 18.52
    expect(expectedNine(16)).toBeCloseTo(9.52);
    expect(r.differentials[0]!.value).toBe(18.5);
  });
});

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

  it('an average that ends in exactly 5 hundredths rounds up', () => {
    const rated = (date: string, rating: number, each: number) => ({ ...round(date, each), tee: { ...tee, rating } });
    // Best two of eight: 20.9 and 18.2, average 19.55 (19.5499... to a computer).
    const r = leagueHandicap([rated('2026-01-01', 69.1, 5), rated('2026-01-02', 71.8, 5), ...[3, 4, 5, 6, 7, 8].map((d) => round(`2026-01-0${d}`, 6))]);
    expect(r.value).toBe(19.6);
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

describe('league handicap: bad tees (Jeff Wolstenholme −4)', () => {
  it('a round on the 72.0/113 placeholder tee is not counted, and is listed', () => {
    const fake = { rating: 72, slope: 113, par: 70, holeCount: 18, name: 'Red', unrated: true };
    const rs = [round('2026-03-01', 4), round('2026-03-02', 4), round('2026-03-03', 4), { ...round('2026-03-04', 4), tee: fake }];
    const r = leagueHandicap(rs);
    expect(r.counted).toBe(3);
    expect(r.value).toBe(-2); // 72 on a 72 tee, three times: 0 − 2
    expect(r.skipped).toEqual([expect.objectContaining({ tee: 'Red 72.0/113', reason: 'the tee has no real course rating yet' })]);
  });
  it('a 9-hole-only course counts as 9 holes, not as a full 18-hole score', () => {
    const nineHoles = holes.slice(0, 9);
    const nineTee = { rating: 34.5, slope: 120, par: 36, holeCount: 9 };
    const r = leagueHandicap([1, 2].map((d) => ({ ...round(`2026-04-0${d}`, 5, nineHoles), tee: nineTee })));
    // two 45s make one 18: (90 − 69) × 113 / 120 = 19.8, not two differentials of about 10
    expect(r.counted).toBe(1);
    expect(r.differentials[0]!.value).toBe(19.8);
    expect(r.differentials[0]!.detail!.map((x) => x.gross)).toEqual([45, 45]);
  });
  it('each line shows the score, adjusted score and tee', () => {
    const blowup = holes.map((h) => (h.number === 1 ? 12 : 4));
    const r = leagueHandicap([round('2026-05-01', blowup)]);
    expect(r.differentials[0]!.detail).toEqual([{ gross: 80, adjusted: 77, tee: '72.0/113' }]);
  });
  it('old rounds keep the number they had: the cap still rounds an exact half as before (its own yes is needed to change it)', () => {
    // 12.7 at 71.8/113 is 12.5: 12 strokes here, 13 in a new round. The hole with stroke index 13 is capped at 6, not 7.
    const gross = holes.map((h) => (h.strokeIndex === 13 ? 12 : h.par));
    const r = { ...round('2026-01-01', 4), gross, tee: { rating: 71.8, slope: 113, par: 72, holeCount: 18 } };
    expect(adjustedGross(r, 12.7)).toBe(72 + 2);
  });
});

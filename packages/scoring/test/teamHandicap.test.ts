import { describe, expect, it } from 'vitest';
import { teamHandicap, DEFAULT_TEAM_HCP } from '../src/teamHandicap';
import { unroundedPlaying } from '../src/handicap';

describe('team handicap (scramble / alternate shot)', () => {
  it('low % + high %: the usual scramble rule 35% + 15%', () => {
    // 35% of 8 = 2.8, 15% of 20 = 3 -> 5.8 -> 6
    expect(teamHandicap({ method: 'low_high', pct1: 35, pct2: 15 }, [20, 8])).toBe(6);
  });
  it('average × %', () => {
    expect(teamHandicap({ method: 'average', pct1: 50, pct2: 0 }, [10, 15])).toBe(6); // 12.5 × 0.5 = 6.25
  });
  it('combined × %: the usual alternate-shot rule 50%', () => {
    expect(teamHandicap({ method: 'combined', pct1: 50, pct2: 0 }, [9, 14])).toBe(12); // 11.5 -> 12 (half up)
  });
  it('gross: no strokes', () => {
    expect(teamHandicap({ method: 'gross', pct1: 0, pct2: 0 }, [9, 14])).toBe(0);
  });
  it('plus handicaps stay below zero; a half rounds up, toward zero', () => {
    expect(teamHandicap({ method: 'combined', pct1: 50, pct2: 0 }, [-2, -1])).toBe(-1); // -1.5 -> -1
    expect(teamHandicap({ method: 'combined', pct1: 50, pct2: 0 }, [-3, -1])).toBe(-2);
  });
  it('defaults per format', () => {
    expect(DEFAULT_TEAM_HCP.scramble).toEqual({ method: 'low_high', pct1: 35, pct2: 15 });
    expect(DEFAULT_TEAM_HCP.alt_shot).toEqual({ method: 'combined', pct1: 50, pct2: 0 });
  });
});

describe('a team is rounded once, at the end (USGA Rule 6.2a, Appendix C)', () => {
  const tee = { rating: 74, slope: 130, par: 72, holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })) };
  it('8.5 and 11.5 at 50% combined is 10, not the 11 that rounding each player first gives', () => {
    const share = [unroundedPlaying(9, 8.5, tee, 100), unroundedPlaying(12, 11.5, tee, 100)];
    expect(share).toEqual([8.5, 11.5]);
    expect(teamHandicap(DEFAULT_TEAM_HCP.alt_shot, share)).toBe(10);
    expect(teamHandicap(DEFAULT_TEAM_HCP.alt_shot, [9, 12])).toBe(11);
  });
  it('uses the allowance and the course handicap when the event does', () => {
    expect(unroundedPlaying(9, 10, tee, 90)).toBe(9);
    expect(unroundedPlaying(14, 10, tee, 100, 'course')).toBeCloseTo(13.504, 3);
  });
  it('keeps the locked-in number when it does not come from the saved index (typed in, imported, or none)', () => {
    expect(unroundedPlaying(12, 8.5, tee, 100)).toBe(12);
    expect(unroundedPlaying(12, null, tee, 100)).toBe(12);
  });
});

import { describe, expect, it } from 'vitest';
import { teamHandicap, DEFAULT_TEAM_HCP } from '../src/teamHandicap';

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

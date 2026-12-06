import { describe, expect, it } from 'vitest';
import { roundMinutes, summarizePace } from '@/lib/paceHistory';

const h = (m: number) => m * 60000;

describe('roundMinutes', () => {
  it('times a complete card, scaled to 18', () => {
    expect(roundMinutes(0, h(250), 18, 18)).toBe(250);
    expect(roundMinutes(0, h(130), 9, 9)).toBe(260);
  });
  it('skips incomplete cards and impossible times', () => {
    expect(roundMinutes(0, h(250), 17, 18)).toBeNull();
    expect(roundMinutes(0, h(60), 18, 18)).toBeNull();
    expect(roundMinutes(0, h(600), 18, 18)).toBeNull();
  });
});

describe('summarizePace', () => {
  it('averages each player over their groups and flags slow ones', () => {
    const m = summarizePace([
      { playerIds: ['a', 'b'], minutes: 280, target: 255 },
      { playerIds: ['a', 'c'], minutes: 270, target: 255 },
      { playerIds: ['b'], minutes: 240, target: 255 },
    ]);
    expect(m.get('a')).toEqual({ rounds: 2, avgMinutes: 275, avgOver: 20, slow: true });
    expect(m.get('b')).toEqual({ rounds: 2, avgMinutes: 260, avgOver: 5, slow: false });
    // one slow round is not enough
    expect(m.get('c')).toEqual({ rounds: 1, avgMinutes: 270, avgOver: 15, slow: false });
  });
});

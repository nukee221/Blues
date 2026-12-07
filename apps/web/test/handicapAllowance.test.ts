import { describe, expect, it } from 'vitest';
import { clampPercent, netText, NetText, playStrokes } from '@/lib/handicapAllowance';

describe('handicap allowance', () => {
  const full = { a: 4, b: 12, c: 21, d: -2 };
  it('100% keeps the course handicaps', () => expect(playStrokes(full)).toEqual(full));
  it('scales and rounds', () => expect(playStrokes(full, 80)).toEqual({ a: 3, b: 10, c: 17, d: -2 }));
  it('0% is no strokes', () => expect(playStrokes(full, 0)).toEqual({ a: 0, b: 0, c: 0, d: 0 }));
  it('off the low man', () => expect(playStrokes({ a: 4, b: 12, c: 21 }, 100, true)).toEqual({ a: 0, b: 8, c: 17 }));
  it('percent first, then off the low man', () => expect(playStrokes({ a: 4, b: 12, c: 21 }, 80, true)).toEqual({ a: 0, b: 7, c: 14 }));
  it('a plus handicap is the low man', () => expect(playStrokes({ a: -2, b: 10 }, 100, true)).toEqual({ a: 0, b: 12 }));
  it('empty is fine', () => expect(playStrokes({}, 90, true)).toEqual({}));
  it('clamps the percent', () => { expect(clampPercent(140)).toBe(100); expect(clampPercent(-5)).toBe(0); expect(clampPercent(NaN)).toBe(100); });
  it('describes it', () => {
    expect(netText({})).toBe('net');
    expect(netText({ percent: 100, offLow: false })).toBe('net');
    expect(netText({ percent: 80 })).toBe('net at 80%');
    expect(NetText({ percent: 80, offLow: true })).toBe('Net at 80%, off the low man');
    expect(netText({ offLow: true })).toBe('net off the low man');
  });
});

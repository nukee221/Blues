import { describe, expect, it } from 'vitest';
import { keepFix, weakSignal } from '@/lib/gpsFix';

const f = (acc: number, at: number) => ({ lat: 34.5, lon: -86.5, acc, at });

describe('GPS fixes', () => {
  it('first fix, better fixes and stale ones are kept', () => {
    expect(keepFix(null, f(80, 0))).toBe(true);
    expect(keepFix(f(10, 0), f(5, 200))).toBe(true);
    expect(keepFix(f(5, 0), f(60, 11_000))).toBe(true);
  });
  it('a poor fix is dropped while a better recent one shows; jitter within a second is dropped, a real move is not', () => {
    expect(keepFix(f(5, 0), f(45, 3000))).toBe(false);
    expect(keepFix(f(5, 0), f(5, 400))).toBe(false);
    expect(keepFix(f(5, 0), f(8, 1500))).toBe(true);
    expect(keepFix(f(5, 0), { lat: 34.501, lon: -86.5, acc: 5, at: 400 })).toBe(true);
  });
  it('weak signal: a poor fix, or none for 30 s', () => {
    expect(weakSignal(null, 0, 29_000)).toBe(false);
    expect(weakSignal(null, 0, 31_000)).toBe(true);
    expect(weakSignal(f(5, 20_000), 0, 40_000)).toBe(false);
    expect(weakSignal(f(45, 20_000), 0, 21_000)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { clockState, clockText } from '@/lib/roundClock';

const T = Date.parse('2026-12-08T15:00:00Z');
const at = (min: number) => new Date(T + min * 60000).toISOString();
const order = Array.from({ length: 18 }, (_, i) => i + 1);

describe('round clock', () => {
  it('not started: no clock until the button or a finished hole', () => {
    expect(clockState({ startedAt: null, paceMinutes: 252, doneAt: {}, order, now: T }).running).toBe(false);
  });
  it('started: time on the current hole, on pace, then behind', () => {
    const c = clockState({ startedAt: at(0), paceMinutes: 252, doneAt: { 1: at(13) }, order, now: T + 20 * 60000 });
    expect(c).toMatchObject({ running: true, hole: 2, holeSinceMs: T + 13 * 60000, perHole: 14 });
    expect(c.pace).toMatchObject({ status: 'on_pace', thru: 1, behind: 0 });
    const late = clockState({ startedAt: at(0), paceMinutes: 252, doneAt: { 1: at(13), 2: at(43) }, order, now: T + 44 * 60000 });
    expect(late.pace).toMatchObject({ status: 'slow', behind: 15 });
  });
  it('no button pressed: the clock starts one hole before the first finished hole', () => {
    const c = clockState({ startedAt: null, paceMinutes: 252, doneAt: { 1: at(14) }, order, now: T + 15 * 60000 });
    expect(c.teeMs).toBe(T);
    expect(c.hole).toBe(2);
  });
  it('a back-nine start and a finished round', () => {
    const back = [10, 11, 12, 13, 14, 15, 16, 17, 18];
    const c = clockState({ startedAt: at(0), paceMinutes: 252, doneAt: {}, order: back, now: T + 60000 });
    expect(c.hole).toBe(10);
    const all = Object.fromEntries(back.map((h, i) => [h, at((i + 1) * 14)]));
    expect(clockState({ startedAt: at(0), paceMinutes: 252, doneAt: all, order: back, now: T }).hole).toBeNull();
  });
  it('clock text', () => {
    expect(clockText(65_000)).toBe('1:05');
    expect(clockText(3_725_000)).toBe('1:02:05');
    expect(clockText(-5)).toBe('0:00');
  });
});

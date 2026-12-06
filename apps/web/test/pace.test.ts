import { describe, expect, it } from 'vitest';
import { hm, pacePosition } from '@/lib/pace';

const order = Array.from({ length: 18 }, (_, i) => i + 1);
const T = Date.UTC(2027, 4, 15, 13, 0); // tee time
const min = (m: number) => T + m * 60000;
const done = (holes: [number, number][]) => new Map(holes.map(([h, m]) => [h, min(m)]));
// 255 min ÷ 18 = 14 min 10 s a hole.

describe('pacePosition', () => {
  it('before the tee time: waiting', () => {
    expect(pacePosition({ teeMs: T, order, paceMinutes: 255, doneAt: new Map(), now: min(-5) })).toMatchObject({ status: 'waiting', thru: 0 });
  });

  it('on pace through 3 holes', () => {
    const r = pacePosition({ teeMs: T, order, paceMinutes: 255, doneAt: done([[1, 14], [2, 28], [3, 42]]), now: min(50) });
    expect(r).toMatchObject({ status: 'on_pace', thru: 3, onHole: 4, behind: 0, elapsed: 50 });
  });

  it('late finishing a hole, or overdue on the next one', () => {
    // hole 2 came in at 40 (expected 28:20): 12 behind.
    expect(pacePosition({ teeMs: T, order, paceMinutes: 255, doneAt: done([[1, 14], [2, 40]]), now: min(41) })).toMatchObject({ status: 'behind', behind: 12, onHole: 3 });
    // thru 1 on time, but now 70 and hole 2 was due at 28:20: 42 behind.
    expect(pacePosition({ teeMs: T, order, paceMinutes: 255, doneAt: done([[1, 14]]), now: min(70) })).toMatchObject({ status: 'slow', behind: 42 });
  });

  it('shotgun start on 10 and a finished round', () => {
    const o = [...order.slice(9), ...order.slice(0, 9)];
    expect(pacePosition({ teeMs: T, order: o, paceMinutes: 255, doneAt: done([[10, 13]]), now: min(20) })).toMatchObject({ thru: 1, onHole: 11 });
    const all = new Map(order.map((h) => [h, min(h * 14)]));
    expect(pacePosition({ teeMs: T, order, paceMinutes: 255, doneAt: all, now: min(400) })).toMatchObject({ status: 'done', onHole: null, elapsed: 252 });
  });

  it('hm', () => {
    expect(hm(255)).toBe('4:15');
    expect(hm(62)).toBe('1:02');
  });
});

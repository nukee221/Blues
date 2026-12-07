import { describe, expect, it } from 'vitest';
import { EASE, SPRING, cubicBezier, springSettles } from '@/lib/motion';

describe('hole map motion', () => {
  it('easing curves start at 0, end at 1 and match CSS', () => {
    for (const e of Object.values(EASE)) {
      expect(e(0)).toBe(0);
      expect(e(1)).toBe(1);
    }
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 3); // linear
    expect(EASE.out(0.5)).toBeGreaterThan(0.8); // fast start, gentle stop
    expect(EASE.in(0.5)).toBeLessThan(0.4); // slow start
  });
  it('the target spring settles in about 250ms; the swipe spring in under 400ms', () => {
    const t = springSettles(0, 1, 0, SPRING.target, 0.01);
    expect(t).toBeGreaterThan(0.15);
    expect(t).toBeLessThan(0.4);
    expect(springSettles(0, 1, 0, SPRING.sheet, 0.01)).toBeLessThan(0.4);
  });
});

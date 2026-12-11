import { describe, expect, it } from 'vitest';
import { pack, unpack, type CourseRow } from '@/lib/courseFinderServer';

const course = (i: number): CourseRow => ({
  id: `c${i}`, name: `Course ${i}`, lat: 34.7, lon: -86.6, city: 'Huntsville', state: 'AL', golfcore_url: null,
  tees: ['Black', 'Blue', 'White', 'Gold', 'Red'].map((name, t) => ({
    id: `c${i}t${t}`, name, par: 72, rating: 71.2, slope: 128, yards: 6500,
    holes: Array.from({ length: 18 }, (_, h) => ({ number: h + 1, par: [4, 5, 3][h % 3]!, yards: h === 7 ? null : 350 + h })),
  })),
});

describe('remembered course list (speed, Dec 2026)', () => {
  it('packs and unpacks to the same courses', () => {
    const rows = [course(1), course(2)];
    expect(unpack(JSON.parse(JSON.stringify(pack(rows))))).toEqual(rows);
  });

  it('keeps 800 courses with 5 tees each under the 2 MB a remembered copy may be', () => {
    const size = JSON.stringify(pack(Array.from({ length: 800 }, (_, i) => course(i)))).length;
    expect(size).toBeLessThan(2 * 1024 * 1024);
  });
});

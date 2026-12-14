import { describe, expect, it } from 'vitest';
import { checkCourse, holeRanges, type CheckCourse } from '@/lib/courseChecklist';

const holes = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ number: from + i, par: 4, stroke_index: from + i }));
const tee = (name: string, o: Partial<CheckCourse['tees'][number]> = {}) => ({ name, rating: 70.1, slope: 125, par: 72, holes: holes(18), ...o });
const marked = (n: number) => Array.from({ length: n }, (_, i) => [{ hole: i + 1, kind: 'tee' }, { hole: i + 1, kind: 'green' }]).flat();
const course = (o: Partial<CheckCourse> = {}): CheckCourse => ({ lat: 34.7, lon: -86.6, tees: [tee('Blue')], points: marked(18), ...o });

describe('holeRanges', () => {
  it('writes holes as short ranges', () => {
    expect(holeRanges([10, 11, 12, 13, 14, 15, 16, 17, 18])).toBe('holes 10–18');
    expect(holeRanges([3, 7, 10, 11, 12])).toBe('holes 3, 7, 10–12');
    expect(holeRanges([5])).toBe('hole 5');
  });
});

describe('checkCourse', () => {
  it('complete: every tee has a full scorecard and every hole has its tee and green on the map', () => {
    expect(checkCourse(course())).toEqual({ group: 'complete', missing: [] });
  });
  it('a 9-hole course is complete with 9 holes', () => {
    expect(checkCourse(course({ tees: [tee('White', { holes: holes(9), par: 36 })], points: marked(9) }))).toEqual({ group: 'complete', missing: [] });
  });
  it('needs holes marked: scorecard fine, map short', () => {
    expect(checkCourse(course({ points: [...marked(7), { hole: 8, kind: 'tee' }] }))).toEqual({ group: 'map', missing: ['Holes marked: 7 of 18'] });
    expect(checkCourse(course({ points: [] }))).toEqual({ group: 'map', missing: ['Holes marked: 0 of 18'] });
  });
  it('needs information: no tees, missing holes, no rating or slope, repeated stroke index, no location', () => {
    expect(checkCourse(course({ tees: [] }))).toEqual({ group: 'info', missing: ['No tees'] });
    const short = tee('Blue', { holes: holes(9) });
    const red = tee('Red', { rating: 0, slope: 0 });
    const si = tee('Gold', { holes: holes(18).map((h) => ({ ...h, stroke_index: h.number > 16 ? 1 : h.number })) });
    expect(checkCourse(course({ tees: [tee('White'), short, red, si], lat: null, lon: null })).missing).toEqual([
      'Blue: holes 10–18 missing', 'Red: no rating', 'Red: no slope', 'Gold: stroke index repeats', 'No map location',
    ]);
    expect(checkCourse(course({ tees: [short, tee('White')] })).group).toBe('info');
  });
  it('information comes before the map: a course missing both is in Needs information, with the map count too', () => {
    expect(checkCourse(course({ tees: [tee('Blue', { slope: 0 })], points: marked(3) }))).toEqual({
      group: 'info', missing: ['Blue: no slope', 'Holes marked: 3 of 18'],
    });
  });
});

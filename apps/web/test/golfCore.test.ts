import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canAdd, compactRoman, diffTee, gcTeeName, matchTee, oldImportName, parseCourse, parseSearch, sameTeeName, type GcTee, type StoredTee } from '@/lib/golfCoreParse';

const fx = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'golfcore.json'), 'utf8'));
const course = parseCourse(fx.course)!;
const stored = (over: Partial<StoredTee> = {}): StoredTee => ({
  id: 't1', name: 'Blue', rating: 72, slope: 113, par: 72, yards: null, protectedBy: null,
  holes: (fx.pars as number[]).map((par, i) => ({ number: i + 1, par, strokeIndex: fx.si[i], yards: null })), ...over,
});

describe('GolfCore', () => {
  it('reads search results and a course, wherever the list sits', () => {
    const list = parseSearch(fx.search);
    expect(list.map((c) => c.slug)).toEqual(['sunset-landing-gc', 'other']);
    expect(list[0]).toMatchObject({ url: 'https://www.golfcore.org/courses/sunset-landing-gc/', lat: 34.79, lon: -86.66 });
    expect(list[1]!.url).toBeNull();
    expect(parseSearch(fx.search.data).length).toBe(2);
    expect(parseSearch({ nope: 1 })).toEqual([]);
    expect(course.tees.map(gcTeeName)).toEqual(['Blue', 'Gold', 'Red (W)', 'Black']);
    // A tee with no holes of its own uses the layout's card, without yards.
    expect(course.tees[1]!.holes[0]).toEqual({ number: 1, par: 4, si: 5, yards: null });
    expect(course.tees[3]!.rating).toBeNull();
    expect(parseCourse('junk')).toBeNull();
  });
  it('matches tees by name, men first; "(W)" is the women’s tee', () => {
    expect(matchTee(stored(), course.tees)!.key).toBe('Sunset Landing|Blue|M');
    expect(matchTee(stored({ name: 'Red (W)' }), course.tees)!.gender).toBe('F');
    expect(matchTee(stored({ name: 'Red' }), course.tees)!.gender).toBe('F');
    expect(matchTee(stored({ name: 'White (old import)' }), course.tees)).toBeNull();
    expect(matchTee(stored({ name: 'Blue (old import)' }), course.tees)!.name).toBe('Blue');
  });
  it('diffs a fake 72.0/113 tee: rating and slope change, yards to fill, same par and SI', () => {
    const d = diffTee(stored(), matchTee(stored(), course.tees)!);
    expect(d).toMatchObject({ rating: true, slope: true, yards: true, parSi: [], changeYards: [] });
    expect(d.fillYards.length).toBe(18);
  });
  it('flags par and stroke index differences', () => {
    const s = stored({ rating: 69.7, slope: 114, yards: 6500 });
    s.holes[0] = { ...s.holes[0]!, strokeIndex: 11 };
    s.holes[4] = { ...s.holes[4]!, par: 5, yards: 999 };
    const d = diffTee(s, matchTee(s, course.tees)!);
    expect(d).toMatchObject({ rating: false, slope: false, yards: false, parSi: [1, 5], changeYards: [5] });
  });
  it('only a complete tee can be added', () => {
    expect(canAdd(course.tees[0]!)).toBeNull();
    expect(canAdd(course.tees[1]!)).toBeNull();
    expect(canAdd(course.tees[3]!)).toBe('No rating or slope');
    expect(canAdd({ ...course.tees[0]!, holes: course.tees[0]!.holes.slice(0, 10) })).toBe('No full scorecard');
    expect(canAdd({ ...course.tees[0]!, holes: course.tees[0]!.holes.map((h, i) => (i === 2 ? { ...h, si: null } : h)) })).toMatch(/missing/);
  });
});

describe('GolfCore tee names (Builder 2026-12-07)', () => {
  it('closes up spaced roman numerals and slashes, leaves other names alone', () => {
    expect(['I I', 'I I I', 'I V', 'V I', 'I / I I', 'I V / V', 'II', 'Blue', 'Blue / White', 'Vista', 'I Tee'].map(compactRoman))
      .toEqual(['II', 'III', 'IV', 'VI', 'I/II', 'IV/V', 'II', 'Blue', 'Blue/White', 'Vista', 'I Tee']);
    expect(sameTeeName('IV/V', 'I V / V')).toBe(true);
    expect(sameTeeName('Blue', 'blue')).toBe(true);
  });
  it('matches a spaced GolfCore tee and an "(old import) 2" tee', () => {
    const gc: GcTee = { key: 'x|I V / V|M', layout: '', name: 'I V / V', gender: 'M', rating: 70, slope: 120, par: 72, yards: null, holes: [] };
    const st = { id: 'a', name: 'IV/V', rating: 70, slope: 120, par: 72, yards: null, holes: [], protectedBy: null };
    expect(matchTee(st, [gc])).toBe(gc);
    const white = { ...gc, key: 'x|White|M', name: 'White' };
    expect(matchTee({ ...st, name: 'White (old import) 2' }, [white])).toBe(white);
    expect(gcTeeName(gc)).toBe('IV/V');
  });
  it('old tee renamed without a clash: (old import), then 2, 3', () => {
    expect(oldImportName('White', ['White'])).toBe('White (old import)');
    expect(oldImportName('White', ['White', 'White (old import)'])).toBe('White (old import) 2');
    expect(oldImportName('White', ['White', 'white (old import)', 'White (old import) 2'])).toBe('White (old import) 3');
  });
});

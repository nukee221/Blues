import { describe, expect, it } from 'vitest';
import { bestMatch, courseHistory, milesBetween, nameMatch, nearbyResults, nines, recommendTee, sameTee, sortCourses, targetYards, type FinderTee } from '@/lib/courseFinder';
import type { TrophyRound } from '@/lib/trophies';

const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
const tee = (id: string, name: string, perHole: number | null, rating = 70): FinderTee => ({
  id, name, par: 72, rating, slope: 125, yards: null,
  holes: PARS.map((par, i) => ({ number: i + 1, par, yards: perHole === null ? null : perHole + (i % 2) })),
});
// 18 holes: perHole*18 + 9 yards.
const black = tee('k', 'Black', 394); // 7101
const blue = tee('b', 'Blue', 375); // 6759
const white = tee('w', 'White', 351); // 6327
const gold = tee('g', 'Gold', 300); // 5409
const red = tee('r', 'Red (W)', 296); // 5337

describe('courseFinder', () => {
  it('par and yards for 18, front and back', () => {
    const n = nines(blue);
    expect(n.all).toEqual({ par: 72, yards: 6759, holes: 18 });
    expect(n.front).toEqual({ par: 36, yards: 375 * 9 + 4, holes: 9 });
    expect(n.back).toEqual({ par: 36, yards: 375 * 9 + 5, holes: 9 });
    expect(nines({ ...tee('x', 'X', null), yards: 6400 }).all.yards).toBe(6400); // the tee's own total
    expect(nines(tee('x', 'X', null)).front!.yards).toBeNull();
    expect(nines({ ...blue, holes: blue.holes.slice(0, 9) }).front).toBeNull();
  });

  it('target length by handicap', () => {
    expect(targetYards(0)).toBe(6900);
    expect(targetYards(10)).toBe(6350);
    expect(targetYards(20)).toBe(5800);
    expect(targetYards(-4)).toBe(7120);
    expect(targetYards(54)).toBe(4800);
  });

  it('recommendation examples', () => {
    const tees = [black, blue, white, gold, red];
    expect(recommendTee(tees, 2.1)!.teeId).toBe('b');
    expect(recommendTee(tees, 0)!.teeId).toBe('b'); // 6,900: Blue (6,759) is nearer than Black (7,101)
    expect(recommendTee(tees, -4)!.teeId).toBe('k');
    expect(recommendTee(tees, 9.6)).toEqual({ teeId: 'w', target: 6370, why: 'For your 9.6 handicap: about 6,370 yards' });
    expect(recommendTee(tees, 28)!.teeId).toBe('g');
    expect(recommendTee([red], 28)!.teeId).toBe('r');
    expect(recommendTee(tees, null)).toBeNull();
    // No yardage: by course rating.
    const noYards = [tee('a', 'Back', null, 73.1), tee('c', 'Middle', null, 69.6), tee('d', 'Front', null, 66.1)];
    expect(recommendTee(noYards, 20)).toEqual({ teeId: 'c', target: null, why: 'For your 20.0 handicap (by course rating)' });
  });

  it('my history at a course', () => {
    const holes = PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: i + 1 }));
    const r = (key: string, date: string, over: number, n = 18): TrophyRound => ({
      key, date, order: 0, label: 'Goose', course: 'Goose', kind: 'everyday', holes: holes.slice(0, n), gross: holes.slice(0, n).map((h, i) => h.par + (i < over ? 1 : 0)), hcp: null, putts: null,
    });
    const h = courseHistory([r('a', '2026-05-01', 10), r('b', '2026-06-01', 6), r('c', '2026-07-01', 2, 9), { ...r('d', '2026-08-01', 0), gross: [4] }]);
    expect(h.played).toBe(3);
    expect(h.best18).toEqual({ gross: 78, date: '2026-06-01', key: 'b' });
    expect(h.avg18).toBe(80);
    expect(h.best9).toEqual({ gross: 38, date: '2026-07-01', key: 'c' });
    expect(h.last).toBe('2026-07-01');
    expect(h.holes[0]).toEqual({ number: 1, par: 4, avg: 5, n: 3 });
    expect(h.holes[17]).toEqual({ number: 18, par: 4, avg: 4, n: 2 });
    expect(courseHistory([]).best18).toBeNull();
  });

  it('sorts favorites, then nearest, then by name', () => {
    const me = { lat: 34.73, lon: -86.59 }; // Huntsville
    const list = [
      { id: '1', name: 'Zeta', lat: 34.74, lon: -86.6, favorite: false },
      { id: '2', name: 'Goose Pond', lat: 34.5866, lon: -86.0777, favorite: false },
      { id: '3', name: 'Alpha', lat: null, lon: null, favorite: false },
      { id: '4', name: 'Fav far', lat: 30, lon: -88, favorite: true },
    ];
    expect(sortCourses(list, me).map((c) => c.id)).toEqual(['4', '1', '2', '3']);
    expect(sortCourses(list, null).map((c) => c.id)).toEqual(['4', '3', '2', '1']);
    expect(sortCourses(list, me)[2]!.miles).toBe(milesBetween(me, { lat: 34.5866, lon: -86.0777 }));
    expect(milesBetween(me, { lat: 34.5866, lon: -86.0777 })).toBeGreaterThan(30);
  });

  it('matches our course to a lookup result by name', () => {
    expect(nameMatch('Goose Pond – Lake Course', 'Goose Pond Colony', 'Goose Pond Colony')).toBeCloseTo(2 / 3);
    const results = [
      { id: 'p', clubName: 'Goose Pond Plantation', courseName: 'Goose Pond Plantation' },
      { id: 'c', clubName: 'Goose Pond Colony', courseName: 'Goose Pond Colony' },
    ];
    expect(bestMatch('Goose Pond Colony', results)!.id).toBe('c');
    expect(bestMatch('Goose Pond – Lake Course', results)).toBeNull(); // a tie with nothing to break it: don't guess
    const at = [{ ...results[0]!, lat: 34.6394, lon: -86.129 }, { ...results[1]!, lat: 34.5886, lon: -86.0817 }];
    expect(bestMatch('Goose Pond – Lake Course', at, { lat: 34.5866, lon: -86.0777 })!.id).toBe('c'); // the nearer one
    expect(bestMatch('Hampton Cove', results)).toBeNull();
    expect(sameTee({ name: 'blue ', par: 72 }, { name: 'Blue', par: 72 })).toBe(true);
    expect(sameTee({ name: 'Blue', par: 71 }, { name: 'Blue', par: 72 })).toBe(false);
  });
});

describe('nearbyResults', () => {
  const home = { lat: 34.7304, lon: -86.5861 };
  const aus = { id: 'a', clubName: 'Colonial Golf Club', courseName: '', lat: -33.8, lon: 151.2 };
  const tex = { id: 't', clubName: 'Colonial Country Club', courseName: '', lat: 32.71, lon: -97.37 };
  const hsv = { id: 'h', clubName: 'Colonial Golf Club', courseName: '', lat: 34.85, lon: -86.56 };
  const none = { id: 'n', clubName: 'Colonial', courseName: '', lat: null, lon: null };
  it('no location: only within 250 miles of home (not Australia or Texas)', () => {
    expect(nearbyResults([aus, tex, hsv, none], null, home).map((r) => r.id)).toEqual(['h']);
    expect(bestMatch('Colonial', nearbyResults([aus, tex], null, home), null)).toBeNull();
  });
  it('with a location: only within 25 miles of it', () => {
    expect(nearbyResults([aus, tex, hsv], { lat: 32.7, lon: -97.4 }, home).map((r) => r.id)).toEqual(['t']);
  });
});

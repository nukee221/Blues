import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dueParts, osmQuery, parseOsm, partEntries, partFor, partStartsOn, sameCourse } from '@/lib/courseLibrary';
import { ALABAMA } from '@/data/courseLibrary/alabama';
import { LIBRARY } from '@/data/courseLibrary';

const osm = parseOsm(JSON.parse(readFileSync(join(__dirname, 'fixtures', 'osm-golf.json'), 'utf8')));

describe('course library', () => {
  it('Alabama: 7 parts, one a week from Dec 7, Huntsville first', () => {
    expect(ALABAMA.parts.map((p) => p.name)).toEqual(['Huntsville area', 'North', 'Birmingham', 'East', 'West', 'Montgomery and Wiregrass', 'Gulf Coast']);
    expect(partStartsOn(ALABAMA, 1)).toBe('2026-12-07');
    expect(partStartsOn(ALABAMA, 2)).toBe('2026-12-14');
    expect(partStartsOn(ALABAMA, 7)).toBe('2027-01-18');
    expect(dueParts(LIBRARY, '2026-12-06')).toEqual([]);
    expect(dueParts(LIBRARY, '2026-12-07').map((p) => p.part)).toEqual([1]);
    expect(dueParts(LIBRARY, '2026-12-15').map((p) => p.part)).toEqual([1, 2]);
  });

  it('the hand-made list has no name twice in a part', () => {
    for (const p of ALABAMA.parts) {
      const names = p.list.map((l) => l.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      expect(p.list.length).toBeGreaterThan(10);
    }
  });

  it('reads named courses from OpenStreetMap, leaving out ranges and unnamed ones', () => {
    expect(osm.map((o) => o.name)).toEqual(['Goose Pond Colony Golf Course', 'Goose Pond Colony Golf Course', 'Cherokee Ridge Country Club', 'Hampton Cove Golf Course', 'Hidden Creek Golf Course', 'Links at Redstone', 'McFarland Park Golf Course']);
    expect(osm.find((o) => o.name === 'Cherokee Ridge Country Club')!.access).toBe('private');
    expect(osm.find((o) => o.name === 'Links at Redstone')!.access).toBe('military');
    expect(osm.find((o) => o.name.startsWith('McFarland'))!.access).toBe('public');
    expect(osmQuery('US-AL')).toContain('area["ISO3166-2"="US-AL"]');
  });

  it('puts a place in the part with the nearest centre', () => {
    expect(partFor(ALABAMA.parts, { lat: 34.73, lon: -86.59 }).name).toBe('Huntsville area');
    expect(partFor(ALABAMA.parts, { lat: 34.80, lon: -87.68 }).name).toBe('North');
    expect(partFor(ALABAMA.parts, { lat: 30.69, lon: -88.04 }).name).toBe('Gulf Coast');
    expect(partFor(ALABAMA.parts, { lat: 33.45, lon: -86.79 }).name).toBe('Birmingham');
  });

  it('matches names both ways', () => {
    expect(sameCourse('Hampton Cove – Highlands', 'Hampton Cove Golf Course')).toBe(true);
    expect(sameCourse('Huntsville Country Club', 'Huntsville Municipal Golf Course')).toBe(false);
    expect(sameCourse('The Links at Redstone – Links', 'Links at Redstone')).toBe(true);
  });

  it('checks the two lists against each other', () => {
    const part = ALABAMA.parts[0]!;
    const e = partEntries(part, ALABAMA.parts, osm);
    const by = (n: string) => e.find((x) => x.name === n)!;
    expect(by('Cherokee Ridge Country Club')).toMatchObject({ source: 'both', access: 'public', lat: 34.422 });
    expect(by('Goose Pond Colony – Lake')).toMatchObject({ source: 'both', lat: 34.5886 });
    expect(by('Goose Pond Colony – Plantation').source).toBe('list');
    expect(by('Hampton Cove – Highlands').source).toBe('both');
    expect(by('Hidden Creek Golf Course')).toMatchObject({ source: 'osm', city: null, access: 'unknown' });
    // Two map shapes of Goose Pond count once; McFarland Park is in North, not here.
    expect(e.filter((x) => x.source === 'osm').map((x) => x.name)).toEqual(['Hidden Creek Golf Course']);
    expect(e.length).toBe(part.list.length + 1);
    const north = partEntries(ALABAMA.parts[1]!, ALABAMA.parts, osm);
    expect(north.find((x) => x.name === 'McFarland Park Golf Course')).toMatchObject({ source: 'both', access: 'public' });
  });
});

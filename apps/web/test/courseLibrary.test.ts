import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REVIEW_DAYS_AHEAD, STATUS_TEXT, bothNames, dropped, dueParts, partsToStart, osmQuery, parseOsm, partEntries, partFor, partStartsOn, partsByWeek, sameCourse, searchName } from '@/lib/courseLibrary';
import { PANAMA } from '@/data/courseLibrary/panama';
import { GEORGIA } from '@/data/courseLibrary/georgia';
import { ALABAMA } from '@/data/courseLibrary/alabama';
import { LIBRARY } from '@/data/courseLibrary';

const osm = parseOsm(JSON.parse(readFileSync(join(__dirname, 'fixtures', 'osm-golf.json'), 'utf8')));

describe('course library', () => {
  it('Alabama: 7 parts from Dec 7, Huntsville first; parts 3–7 after Georgia’s coast and Panama', () => {
    expect(ALABAMA.parts.map((p) => p.name)).toEqual(['Huntsville area', 'North', 'Birmingham', 'East', 'West', 'Montgomery and Wiregrass', 'Gulf Coast']);
    expect(partStartsOn(ALABAMA, 1)).toBe('2026-12-07');
    expect(partStartsOn(ALABAMA, 2)).toBe('2026-12-14');
    expect(partStartsOn(ALABAMA, 3)).toBe('2027-01-11');
    expect(partStartsOn(ALABAMA, 7)).toBe('2027-02-08');
    expect(dueParts(LIBRARY, '2026-12-06')).toEqual([]);
    expect(dueParts(LIBRARY, '2026-12-07').map((p) => p.part)).toEqual([1]);
    expect(dueParts(LIBRARY, '2026-12-15').map((p) => `${p.state}${p.part}`)).toEqual(['AL1', 'AL2', 'PA1']);
  });

  it('the order (Stephen, 2026-12-08): AL 1–2, Savannah and South Georgia, Panama by Jan 14, AL 3–7, the rest of Georgia', () => {
    expect(LIBRARY.map((l) => l.name)).toEqual(['Alabama', 'Panama', 'Georgia']);
    expect(PANAMA.parts.length).toBe(1);
    expect(partStartsOn(PANAMA, 1)).toBe('2026-12-13'); // Stephen 2026-12-13: Panama now, Savannah to Jan 4
    expect(GEORGIA.parts.length).toBe(7);
    expect(GEORGIA.parts.slice(0, 2).map((p) => p.name)).toEqual(['Savannah and the coast', 'South Georgia']);
    expect(partStartsOn(GEORGIA, 1)).toBe('2027-01-04');
    expect(partStartsOn(GEORGIA, 2)).toBe('2026-12-21'); // Stephen 2026-12-14: for Kinderlou Forest
    expect(partStartsOn(GEORGIA, 3)).toBe('2027-02-15');
    expect(partStartsOn(GEORGIA, 7)).toBe('2027-03-15');
    const weeks = partsByWeek(LIBRARY);
    expect(weeks.map((w) => `${w.part.state}${w.part.part} ${w.startsOn}`)).toEqual([
      'AL1 2026-12-07', 'PA1 2026-12-13', 'AL2 2026-12-14', 'GA2 2026-12-21', 'GA1 2027-01-04',
      'AL3 2027-01-11', 'AL4 2027-01-18', 'AL5 2027-01-25', 'AL6 2027-02-01', 'AL7 2027-02-08',
      'GA3 2027-02-15', 'GA4 2027-02-22', 'GA5 2027-03-01', 'GA6 2027-03-08', 'GA7 2027-03-15',
    ]);
    expect(dueParts(LIBRARY, '2027-01-04').map((p) => `${p.state}${p.part}`)).toEqual(['AL1', 'AL2', 'PA1', 'GA1', 'GA2']);
    expect(dueParts(LIBRARY, '2026-12-13').map((p) => `${p.state}${p.part}`)).toEqual(['AL1', 'PA1']);
    expect(osmQuery('PA')).toContain('area["ISO3166-1"="PA"][admin_level=2]');
  });

  it('the next part starts early when the queue is empty (Stephen, 2026-12-13)', () => {
    const started = new Set(['AL:1', 'PA:1']);
    // Something still waiting to be looked up: nothing early.
    expect(partsToStart(LIBRARY, '2026-12-13', started, false)).toEqual([]);
    // All looked up: the next part in date order (Alabama 2, due Dec 14) starts now, marked early.
    expect(partsToStart(LIBRARY, '2026-12-13', started, true).map((x) => `${x.part.state}${x.part.part} ${x.early}`)).toEqual(['AL2 true']);
    // A part whose date has come starts on time, and nothing else starts early alongside it.
    expect(partsToStart(LIBRARY, '2026-12-14', started, true).map((x) => `${x.part.state}${x.part.part} ${x.early}`)).toEqual(['AL2 false']);
    // After Alabama 2: South Georgia (Dec 21) is next in date order.
    expect(partsToStart(LIBRARY, '2026-12-16', new Set([...started, 'AL:2']), true).map((x) => `${x.part.state}${x.part.part}`)).toEqual(['GA2']);
  });

  it('a part fills its list 7 days early to wait for the commissioner (Stephen, 2026-12-13; 7 days from 2026-12-14)', () => {
    const started = new Set(['AL:1', 'PA:1']);
    expect(REVIEW_DAYS_AHEAD).toBe(7);
    // Alabama 2 (Dec 14) is within 7 days of Dec 13 even while lookups are still going: it fills early.
    expect(partsToStart(LIBRARY, '2026-12-13', started, false, REVIEW_DAYS_AHEAD).map((x) => `${x.part.state}${x.part.part} ${x.early}`)).toEqual(['AL2 true']);
    // South Georgia (Dec 21) fills on Dec 14, not before; Savannah (Jan 4) on Dec 28.
    const al2 = new Set([...started, 'AL:2']);
    expect(partsToStart(LIBRARY, '2026-12-13', al2, false, REVIEW_DAYS_AHEAD)).toEqual([]);
    expect(partsToStart(LIBRARY, '2026-12-14', al2, false, REVIEW_DAYS_AHEAD).map((x) => `${x.part.state}${x.part.part}`)).toEqual(['GA2']);
    const ga2 = new Set([...al2, 'GA:2']);
    expect(partsToStart(LIBRARY, '2026-12-27', ga2, false, REVIEW_DAYS_AHEAD)).toEqual([]);
    expect(partsToStart(LIBRARY, '2026-12-28', ga2, false, REVIEW_DAYS_AHEAD).map((x) => `${x.part.state}${x.part.part}`)).toEqual(['GA1']);
    expect(STATUS_TEXT.held).toBe('Waiting for your OK');
  });

  it('Panama keeps both names; searches use the Spanish one without accents', () => {
    expect(searchName('Club de Golf de Panamá (Panama Golf Club)')).toBe('Club de Golf de Panama');
    expect(searchName('Hampton Cove – Highlands')).toBe('Hampton Cove');
    expect(bothNames('Club de Golf de Panamá (Panama Golf Club)')).toBe(true);
    expect(bothNames('Hampton Cove – Highlands')).toBe(false);
    expect(sameCourse('Club de Golf de Panamá (Panama Golf Club)', 'Club De Golf De Panama Panama Golf Course')).toBe(true);
    expect(sameCourse('Tucán Country Club (Tucan Golf Club)', 'Tucan Country Club')).toBe(true);
  });

  it('the hand-made lists have no name twice in a part', () => {
    for (const p of LIBRARY.flatMap((l) => l.parts)) {
      const names = p.list.map((l) => l.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      expect(p.list.length).toBeGreaterThan(10);
      expect(p.list.every((l) => !l.name.includes('?'))).toBe(true);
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

  it('keeps closed, renamed and duplicate courses out of a part (Stephen, 2026-12-13)', () => {
    const al1 = ALABAMA.parts[0]!;
    expect(dropped(al1, 'decatur country club')).toBe(true);
    expect(dropped(al1, 'Burning Tree Country Club')).toBe(false);
    const osm = [
      { osmId: 'a', name: 'Goosepond Plantation Golf Course', lat: 34.66, lon: -86.02, access: 'public' as const },
      { osmId: 'b', name: 'Fox Run Golf Course', lat: 34.85, lon: -86.57, access: 'public' as const },
    ];
    const names = partEntries(al1, ALABAMA.parts, osm).map((e) => e.name);
    for (const n of ['Goosepond Plantation Golf Course', 'Fox Run Golf Course', 'Arab Country Club', 'Albertville Golf and Country Club']) expect(names).not.toContain(n);
    expect(names).toContain('Big Spring Lake Golf Club');
    expect(names).toContain('Terrapin Hills Country Club');
    // Every name on a list is not also dropped.
    for (const lib of LIBRARY) for (const p of lib.parts) for (const l of p.list) expect(dropped(p, l.name)).toBe(false);
  });
});

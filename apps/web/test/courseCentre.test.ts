import { describe, expect, it } from 'vitest';
import { FAR_YARDS, mapStart, middleOf, sameFamily } from '@/lib/courseCentre';
import { yardsBetween } from '@/lib/geo';

const lake = { lat: 34.5866, lon: -86.0777 };
const holes = [{ lat: 34.59, lon: -86.08 }, { lat: 34.592, lon: -86.082 }];
const home = { lat: 34.73, lon: -86.59 }; // ~30 miles away

describe('course map start', () => {
  it('middle of the placed spots', () => {
    expect(middleOf([])).toBeNull();
    expect(middleOf(holes)!.lat).toBeCloseTo(34.591, 6);
    expect(middleOf(holes)!.lon).toBeCloseTo(-86.081, 6);
  });
  it('a saved spot far from the holes is ignored (Use my location at home)', () => {
    expect(yardsBetween(home, middleOf(holes)!)).toBeGreaterThan(FAR_YARDS);
    expect(mapStart(home, holes)).toEqual(middleOf(holes));
  });
  it('a saved spot near the holes is kept', () => {
    expect(mapStart(lake, holes)).toEqual(lake);
  });
  it('nothing placed: the saved spot, or nothing', () => {
    expect(mapStart(home, [])).toEqual(home);
    expect(mapStart(null, [])).toBeNull();
    expect(mapStart(null, holes)).toEqual(middleOf(holes));
  });
  it('same first two words in the name', () => {
    expect(sameFamily('Goose Pond – Plantation', 'Goose Pond – Lake')).toBe(true);
    expect(sameFamily('Hampton Cove – River', 'Hampton Cove – Highlands')).toBe(true);
    expect(sameFamily('Huntsville Country Club', 'Huntsville Municipal')).toBe(false);
    expect(sameFamily('Cherokee', 'Cherokee Ridge')).toBe(false);
  });
});

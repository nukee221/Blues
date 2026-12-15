import { describe, expect, it } from 'vitest';
import { usgsCovers, osmTiles, OSM_TILE } from '@/lib/mapImagery';
import { roughTiles } from '@/lib/holeMap';

describe('usgsCovers: where USGS aerial photos exist', () => {
  it('the US, Alaska, Hawaii and Puerto Rico', () => {
    expect(usgsCovers({ lat: 34.73, lon: -86.59 })).toBe(true); // Huntsville
    expect(usgsCovers({ lat: 30.83, lon: -83.28 })).toBe(true); // Valdosta, GA
    expect(usgsCovers({ lat: 61.2, lon: -149.9 })).toBe(true); // Anchorage
    expect(usgsCovers({ lat: 21.3, lon: -157.8 })).toBe(true); // Honolulu
    expect(usgsCovers({ lat: 18.4, lon: -66.1 })).toBe(true); // San Juan
  });
  it('not Panama, Mexico or Canada', () => {
    expect(usgsCovers({ lat: 9.02, lon: -79.53 })).toBe(false); // Panama City
    expect(usgsCovers({ lat: 21.16, lon: -86.85 })).toBe(false); // Cancún
    expect(usgsCovers({ lat: 25.5, lon: -103.0 })).toBe(false); // northern Mexico, south of Texas
    expect(usgsCovers({ lat: 51.0, lon: -114.0 })).toBe(false); // Calgary
  });
});

describe('OpenStreetMap tiles outside the US', () => {
  it('the drawing replaces the photo tiles for the players’ hole map', () => {
    const sw = { lat: 9.0, lon: -79.54 }, ne = { lat: 9.004, lon: -79.536 };
    const tiles = roughTiles(sw, ne);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((t) => t.url.startsWith('https://tile.openstreetmap.org/'))).toBe(true);
    expect(roughTiles({ lat: 34.73, lon: -86.6 }, { lat: 34.734, lon: -86.596 }).every((t) => t.url.includes('nationalmap.gov'))).toBe(true);
    expect(osmTiles(sw, ne)[0]!.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/17\/\d+\/\d+\.png$/);
    expect(OSM_TILE).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  });
});

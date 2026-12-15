import { describe, expect, it } from 'vitest';
import { googleTiles, usgsCovers, osmTiles, OSM_TILE } from '@/lib/mapImagery';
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

describe('Google aerial tiles outside the US', () => {
  const g = { session: 'SESS', key: 'KEY' };
  const sw = { lat: 8.948, lon: -79.641 }, ne = { lat: 8.957, lon: -79.633 };
  it('uses the session and key in each tile, as sharp as fits in 30 tiles', () => {
    const t = googleTiles(g, sw, ne);
    expect(t.length).toBeGreaterThan(0);
    expect(t.length).toBeLessThanOrEqual(30);
    expect(t[0]!.url).toMatch(/^https:\/\/tile\.googleapis\.com\/v1\/2dtiles\/\d+\/\d+\/\d+\?session=SESS&key=KEY$/);
    const z = Number(t[0]!.url.split('/')[5]);
    expect(z).toBeGreaterThanOrEqual(16);
    expect(z).toBeLessThanOrEqual(19);
  });
  it('covers the whole box', () => {
    const t = googleTiles(g, sw, ne);
    expect(Math.min(...t.map((x) => x.sw.lat))).toBeLessThanOrEqual(sw.lat);
    expect(Math.max(...t.map((x) => x.ne.lat))).toBeGreaterThanOrEqual(ne.lat);
    expect(Math.min(...t.map((x) => x.sw.lon))).toBeLessThanOrEqual(sw.lon);
    expect(Math.max(...t.map((x) => x.ne.lon))).toBeGreaterThanOrEqual(ne.lon);
  });
  it('the hole map takes Google photos outside the US when there is a session, else the drawing', () => {
    expect(roughTiles(sw, ne, undefined, g)[0]!.url).toContain('tile.googleapis.com');
    expect(roughTiles(sw, ne)[0]!.url).toContain('tile.openstreetmap.org');
    const hsv = { lat: 34.588, lon: -86.081 }, hne = { lat: 34.59, lon: -86.077 };
    expect(roughTiles(hsv, hne, undefined, g)[0]!.url).toContain('nationalmap.gov'); // US stays USGS
  });
});

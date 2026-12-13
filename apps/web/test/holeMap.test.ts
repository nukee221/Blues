import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bearing, frame, greenDepth, hazardYards, holeFeatures, holePictures, mercator, naipUrl, osmHolePoints, overpassQuery, parseHoleLines, parseOverpass, pointInRing, ringYards, roughTiles, thin, type Ring } from '@/lib/holeMap';

// A hole running due north: tee at the origin, green 300 m north (≈ 328 yards).
const tee = { lat: 34.58, lon: -86.08 };
const f = frame(tee);
const at = (x: number, y: number) => f.ll(x, y);
const box = (cx: number, cy: number, hw: number, hh: number): Ring => {
  const c = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]] as const;
  return c.map(([x, y]) => { const p = at(cx + x, cy + y); return [p.lat, p.lon] as [number, number]; });
};
const green = at(0, 300);

describe('holeMap', () => {
  it('bearing points north, east, south', () => {
    expect(bearing(tee, green)).toBeCloseTo(0, 0);
    expect(bearing(tee, at(100, 0))).toBeCloseTo(90, 0);
    expect(bearing(tee, at(0, -100))).toBeCloseTo(180, 0);
  });

  it('front and back of the green along the line through its middle', () => {
    const ring = box(0, 300, 12, 15); // 30 m deep: front at 285 m, back at 315 m
    const d = greenDepth(tee, green, ring)!;
    expect(d.front).toBe(Math.round(285 / 0.9144));
    expect(d.back).toBe(Math.round(315 / 0.9144));
    expect(greenDepth(green, at(0, 301), ring)).toBeNull(); // standing on the green
  });

  it('reach and carry for a bunker beside the line, and nothing for one behind you', () => {
    const bunker = box(20, 200, 5, 10); // 190–210 m, its near edge 15 m right of the line
    expect(hazardYards(tee, green, bunker)).toEqual({ reach: Math.round(190 / 0.9144), carry: Math.round(210 / 0.9144), side: Math.round(15 / 0.9144) });
    expect(hazardYards(tee, green, box(0, -50, 5, 5))).toBeNull();
  });

  it('matches a hole’s green and nearby hazards, and leaves out the next fairway’s', () => {
    const features = [
      { kind: 'green' as const, ring: box(0, 300, 12, 15) },
      { kind: 'green' as const, ring: box(200, 300, 12, 15) },
      { kind: 'bunker' as const, ring: box(30, 220, 5, 5) },
      { kind: 'bunker' as const, ring: box(150, 150, 5, 5) },
      { kind: 'water' as const, ring: box(0, 330, 30, 5) }, // just past the green
    ];
    const h = holeFeatures(tee, green, features);
    expect(h.greenRing).toBe(features[0]!.ring);
    expect(h.hazards.map((x) => x.kind)).toEqual(['bunker', 'water']);
    expect(holeFeatures(tee, at(0, 330), [features[0]!]).greenRing).toBe(features[0]!.ring); // within 35 m of the outline's middle
    expect(holeFeatures(tee, at(0, 400), [features[0]!]).greenRing).toBeNull();
  });

  it('uses the green the commissioner chose for the hole, a traced one first, and skips greens chosen elsewhere', () => {
    const osm = { kind: 'green' as const, ring: box(0, 300, 12, 15), source: 'osm' as const };
    const far = { kind: 'green' as const, ring: box(200, 300, 12, 15), source: 'osm' as const, hole: 5 };
    expect(holeFeatures(tee, green, [osm, far], 5).greenRing).toBe(far.ring); // chosen for hole 5, even far from its point
    expect(holeFeatures(tee, green, [osm, far], 4).greenRing).toBe(osm.ring); // hole 4 falls back to the green point
    const traced = { kind: 'green' as const, ring: box(0, 300, 10, 12), source: 'admin' as const, hole: 5 };
    expect(holeFeatures(tee, green, [far, traced], 5).greenRing).toBe(traced.ring);
    expect(holeFeatures(tee, green, [{ ...osm, hole: 0 }], 4).greenRing).toBeNull(); // not a hole's green
    expect(holeFeatures(tee, green, [{ ...osm, hole: 7 }], 4).greenRing).toBeNull(); // another hole's green
    const tracedFree = { kind: 'green' as const, ring: box(0, 300, 10, 12), source: 'admin' as const, hole: null };
    expect(holeFeatures(tee, green, [osm, tracedFree], 4).greenRing).toBe(tracedFree.ring); // both hold the point: the trace wins
  });

  it('point in ring', () => {
    expect(pointInRing(green, box(0, 300, 5, 5))).toBe(true);
    expect(pointInRing(tee, box(0, 300, 5, 5))).toBe(false);
  });

  it('parses Overpass greens, bunkers and water; skips open ways and other tags', () => {
    const geom = box(0, 300, 5, 5).map(([lat, lon]) => ({ lat, lon }));
    const json = { elements: [
      { type: 'way', id: 1, tags: { golf: 'green' }, geometry: geom },
      { type: 'way', id: 2, tags: { golf: 'bunker' }, geometry: geom },
      { type: 'way', id: 3, tags: { natural: 'water' }, geometry: geom },
      { type: 'way', id: 4, tags: { golf: 'lateral_water_hazard' }, geometry: geom },
      { type: 'way', id: 5, tags: { golf: 'fairway' }, geometry: geom },
      { type: 'way', id: 6, tags: { golf: 'green' }, geometry: geom.slice(0, 4) },
      { type: 'node', id: 7 },
    ] };
    expect(parseOverpass(json).map((x) => [x.kind, x.osmWay])).toEqual([['green', 1], ['bunker', 2], ['water', 3], ['water', 4]]);
    expect(parseOverpass(null)).toEqual([]);
  });

  it('thins long outlines and keeps them closed', () => {
    const ring: Ring = Array.from({ length: 301 }, (_, i) => [34 + Math.sin(i / 48) / 1000, -86 + Math.cos(i / 48) / 1000]);
    const t = thin(ring, 60);
    expect(t.length).toBeLessThanOrEqual(61);
    expect(t[0]).toEqual(t[t.length - 1]);
  });

  it('rings every 50 yards, mercator and the USGS address', () => {
    expect(ringYards(320)).toEqual([50, 100, 150, 200, 250, 300]);
    expect(mercator({ lat: 0, lon: 0 })[1]).toBeCloseTo(0, 5);
    const url = naipUrl(tee, green, 400, 800);
    expect(url).toContain('USGSNAIPPlus/ImageServer/exportImage?bbox=');
    expect(url).toContain('size=400,800');
  });

  it('works out the sharp hole and green pictures from the tee and green alone, covering both', () => {
    const a = holePictures(tee, green);
    expect(holePictures(tee, green)).toEqual(a); // the same address every time, so a picture loaded ahead is reused
    for (const p of [tee, green]) {
      expect(p.lat).toBeGreaterThan(a.hole.sw.lat);
      expect(p.lat).toBeLessThan(a.hole.ne.lat);
      expect(p.lon).toBeGreaterThan(a.hole.sw.lon);
      expect(p.lon).toBeLessThan(a.hole.ne.lon);
    }
    expect(green.lat).toBeGreaterThan(a.green.sw.lat);
    expect(green.lat).toBeLessThan(a.green.ne.lat);
    expect(tee.lat < a.green.sw.lat || tee.lat > a.green.ne.lat || tee.lon < a.green.sw.lon || tee.lon > a.green.ne.lon).toBe(true);
    const size = (u: string) => u.match(/size=(\d+),(\d+)/)!.slice(1).map(Number);
    expect(Math.max(...size(a.hole.url))).toBe(1400);
    expect(Math.max(...size(a.green.url))).toBe(700);
  });

  it('lists the quick USGS tiles that cover a box', () => {
    const sw = { lat: 34.588, lon: -86.081 }, ne = { lat: 34.590, lon: -86.077 };
    const t = roughTiles(sw, ne);
    expect(t.length).toBeGreaterThan(0);
    expect(t[0]!.url).toMatch(/USGSImageryOnly\/MapServer\/tile\/16\/\d+\/\d+$/);
    expect(Math.min(...t.map((q) => q.sw.lat))).toBeLessThanOrEqual(sw.lat);
    expect(Math.max(...t.map((q) => q.ne.lat))).toBeGreaterThanOrEqual(ne.lat);
    expect(Math.min(...t.map((q) => q.sw.lon))).toBeLessThanOrEqual(sw.lon);
    expect(Math.max(...t.map((q) => q.ne.lon))).toBeGreaterThanOrEqual(ne.lon);
  });
});

describe('OpenStreetMap hole lines (GPS plan step 2)', () => {
  const fx = JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'overpass-course.json'), 'utf8'));
  it('reads numbered golf=hole lines: tee at the start, green at the end', () => {
    const lines = parseHoleLines(fx);
    expect(lines).toHaveLength(19);
    expect(lines.find((l) => l.hole === 5)).toMatchObject({ par: 3, start: { lat: 34.4175, lon: -86.57 } });
    expect(parseHoleLines({ elements: [{ type: 'way', tags: { golf: 'hole', ref: '19' }, geometry: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] }] })).toEqual([]);
  });
  it('tee and green points: green = middle of the outline it ends in; a hole drawn twice is left out', () => {
    const { holes, twice } = osmHolePoints(parseHoleLines(fx), parseOverpass(fx));
    expect(twice).toEqual([18]);
    expect(holes.map((h) => h.hole)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
    const h1 = holes[0]!;
    expect(h1.outline).toBe(true);
    expect(h1.tee).toEqual({ lat: 34.4115, lon: -86.57 });
    expect(h1.green.lat).toBeCloseTo(34.4115, 6);
    expect(h1.green.lon).toBeCloseTo(-86.566, 6);
  });
  it('the query asks for hole lines too', () => {
    expect(overpassQuery({ lat: 34.4, lon: -86.5 })).toContain('|hole)$');
  });
});

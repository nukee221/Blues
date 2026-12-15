/** Hole map geometry (Batch 7 step 7). Pure (tested): no network, no React. */
import { googleTiles, osmTiles, usgsCovers, type GoogleSession } from '@/lib/mapImagery';
import { yardsBetween, type LatLon } from '@/lib/geo';

export type Ring = [number, number][]; // [lat, lon] pairs
export type FeatureKind = 'green' | 'bunker' | 'water';
/** An outline. hole (0093): null = matched at view time; 1–18 = the commissioner chose it for that hole; 0 = not a hole's green. */
export type Feature = { kind: FeatureKind; ring: Ring; osmWay?: number | null; hole?: number | null; source?: 'osm' | 'admin' };
export type Hazard = { kind: 'bunker' | 'water'; ring: Ring };

const M_PER_DEG = 111_320;
const YD = 0.9144;

/** A flat frame in metres (x east, y north) around an origin; plenty accurate across one golf hole. */
export function frame(origin: LatLon) {
  const k = Math.cos((origin.lat * Math.PI) / 180);
  return {
    xy: (p: LatLon): [number, number] => [(p.lon - origin.lon) * M_PER_DEG * k, (p.lat - origin.lat) * M_PER_DEG],
    ll: (x: number, y: number): LatLon => ({ lat: origin.lat + y / M_PER_DEG, lon: origin.lon + x / (M_PER_DEG * k) }),
  };
}

/** Compass bearing from a to b in degrees (0 = north, 90 = east). */
export function bearing(a: LatLon, b: LatLon): number {
  const [x, y] = frame(a).xy(b);
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

const ll = (p: [number, number]): LatLon => ({ lat: p[0], lon: p[1] });

export function pointInRing(p: LatLon, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i]!;
    const [yj, xj] = ring[j]!;
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(ring: Ring): LatLon {
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
  return { lat: pts.reduce((s, p) => s + p[0], 0) / pts.length, lon: pts.reduce((s, p) => s + p[1], 0) / pts.length };
}

/** Keep at most `max` points of a ring (every n-th), always closed; outlines stay light enough to send to phones. */
export function thin(ring: Ring, max = 60): Ring {
  const r6 = (p: [number, number]): [number, number] => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];
  const step = Math.max(1, Math.ceil(ring.length / max));
  const out = ring.filter((_, i) => i % step === 0).map(r6);
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) out.push(first);
  return out;
}

/** Greens, bunkers and water from an Overpass `out geom` answer (closed ways only). */
export function parseOverpass(json: unknown): Feature[] {
  const els = (json as { elements?: { type?: string; id?: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] })?.elements ?? [];
  const out: Feature[] = [];
  for (const e of els) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 4) continue;
    const g = e.geometry;
    if (g[0]!.lat !== g[g.length - 1]!.lat || g[0]!.lon !== g[g.length - 1]!.lon) continue;
    const t = e.tags ?? {};
    const kind: FeatureKind | null = t.golf === 'green' ? 'green' : t.golf === 'bunker' || t.natural === 'sand' ? 'bunker'
      : t.golf === 'water_hazard' || t.golf === 'lateral_water_hazard' || t.natural === 'water' ? 'water' : null;
    if (!kind) continue;
    out.push({ kind, ring: thin(g.map((p) => [p.lat, p.lon] as [number, number]), kind === 'water' ? 120 : 60), osmWay: e.id ?? null });
  }
  return out;
}

/** The Overpass query for a course: outlines and numbered hole lines (golf=hole) within `radius` metres of its centre. */
export function overpassQuery(c: LatLon, radius = 1800): string {
  const a = `(around:${radius},${c.lat},${c.lon})`;
  return `[out:json][timeout:60];(way["golf"~"^(green|bunker|water_hazard|lateral_water_hazard|hole)$"]${a};way["natural"="water"]${a};);out geom;`;
}

/** A numbered hole line from OpenStreetMap: drawn from the tee (start) to the green (end). */
export type HoleLine = { hole: number; par: number | null; start: LatLon; end: LatLon; osmWay: number | null };

/** golf=hole lines with a hole number (ref 1–18) from an Overpass `out geom` answer. */
export function parseHoleLines(json: unknown): HoleLine[] {
  const els = (json as { elements?: { type?: string; id?: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] })?.elements ?? [];
  const out: HoleLine[] = [];
  for (const e of els) {
    const t = e.tags ?? {};
    if (e.type !== 'way' || t.golf !== 'hole' || !e.geometry || e.geometry.length < 2) continue;
    const hole = Number(t.ref);
    if (!Number.isInteger(hole) || hole < 1 || hole > 18) continue;
    const par = Number(t.par);
    const g = e.geometry;
    out.push({ hole, par: Number.isInteger(par) && par >= 3 && par <= 6 ? par : null, start: { lat: g[0]!.lat, lon: g[0]!.lon }, end: { lat: g[g.length - 1]!.lat, lon: g[g.length - 1]!.lon }, osmWay: e.id ?? null });
  }
  return out;
}

export type OsmHole = { hole: number; par: number | null; tee: LatLon; green: LatLon; outline: boolean };

/**
 * Tee and green points from the hole lines: tee = where the line starts; green = the middle of the green outline the line
 * ends in (or the nearest within 35 m), else the line's end. A hole number drawn twice (two courses close together) is
 * left out, to be placed by hand.
 */
export function osmHolePoints(lines: HoleLine[], features: Feature[]): { holes: OsmHole[]; twice: number[] } {
  const count = new Map<number, number>();
  for (const l of lines) count.set(l.hole, (count.get(l.hole) ?? 0) + 1);
  const twice = [...count].filter(([, n]) => n > 1).map(([h]) => h).sort((a, b) => a - b);
  const greens = features.filter((f) => f.kind === 'green');
  const holes = lines.filter((l) => count.get(l.hole) === 1).map((l): OsmHole => {
    const fr = frame(l.end);
    let ring = greens.find((g) => pointInRing(l.end, g.ring))?.ring ?? null;
    if (!ring) {
      let best = 35;
      for (const g of greens) {
        const d = Math.hypot(...fr.xy(centroid(g.ring)));
        if (d < best) { best = d; ring = g.ring; }
      }
    }
    const r6 = (p: LatLon) => ({ lat: Math.round(p.lat * 1e7) / 1e7, lon: Math.round(p.lon * 1e7) / 1e7 });
    return { hole: l.hole, par: l.par, tee: r6(l.start), green: r6(ring ? centroid(ring) : l.end), outline: !!ring };
  }).sort((a, b) => a.hole - b.hole);
  return { holes, twice };
}

/** Distance in metres from p to the segment a–b (in a frame's metres). */
function toSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * The outlines that belong to one hole. Its green: the one the commissioner chose for this hole (a traced one first),
 * else the outline holding the green point, else the nearest within 35 m, leaving out greens chosen for another hole or
 * marked "not a hole's green" (a traced one wins where two hold the point). Then the bunkers and water within 55 m of
 * the tee-to-green line (carried 30 m past the green). Matched here, at view time, so a moved tee or green point never
 * strands an outline.
 */
export function holeFeatures(tee: LatLon | undefined, green: LatLon, features: Feature[], hole?: number): { greenRing: Ring | null; hazards: Hazard[] } {
  const f = frame(green);
  const g: [number, number] = [0, 0];
  const greens = features.filter((x) => x.kind === 'green');
  const admin = (x: Feature) => (x.source === 'admin' ? 0 : 1);
  const chosen = hole === undefined ? [] : greens.filter((x) => x.hole === hole).sort((a, b) => admin(a) - admin(b));
  let greenRing: Ring | null = chosen[0]?.ring ?? null;
  if (!greenRing) {
    const free = greens.filter((x) => x.hole == null);
    const holding = free.filter((x) => pointInRing(green, x.ring)).sort((a, b) => admin(a) - admin(b));
    greenRing = holding[0]?.ring ?? null;
    let best = 35;
    for (const x of holding.length ? [] : free) {
      const d = Math.hypot(...f.xy(centroid(x.ring)));
      if (d < best) { best = d; greenRing = x.ring; }
    }
  }
  const t = tee ? f.xy(tee) : g;
  const tl = Math.hypot(t[0], t[1]) || 1;
  const past: [number, number] = [(-t[0] / tl) * 30, (-t[1] / tl) * 30];
  const hazards: Hazard[] = [];
  for (const x of features) {
    if (x.kind === 'green') continue;
    const near = x.ring.some((p) => toSegment(f.xy(ll(p)), t, past) <= 55) || (tee ? pointInRing({ lat: (tee.lat + green.lat) / 2, lon: (tee.lon + green.lon) / 2 }, x.ring) : false);
    if (near) hazards.push({ kind: x.kind, ring: x.ring });
  }
  return { greenRing, hazards };
}

/**
 * Front and back of the green, in yards from `from`, along the line from `from` through the green's middle: where that
 * line enters and leaves the outline. Null when standing on the green or the line misses it.
 */
export function greenDepth(from: LatLon, middle: LatLon, ring: Ring): { front: number; back: number } | null {
  if (pointInRing(from, ring)) return null;
  const f = frame(from);
  const [mx, my] = f.xy(middle);
  const len = Math.hypot(mx, my);
  if (!len) return null;
  const ux = mx / len;
  const uy = my / len;
  const hits: number[] = [];
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = f.xy(ll(ring[i]!));
    const [bx, by] = f.xy(ll(ring[i + 1]!));
    const ex = bx - ax;
    const ey = by - ay;
    const den = ux * ey - uy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (ax * ey - ay * ex) / den; // along the ray
    const s = (ax * uy - ay * ux) / den; // along the edge
    if (t > 0 && s >= 0 && s <= 1) hits.push(t);
  }
  if (hits.length < 2) return null;
  return { front: Math.round(Math.min(...hits) / YD), back: Math.round(Math.max(...hits) / YD) };
}

/**
 * Yards to reach and to carry a hazard, measured along the line from `from` toward `to` (the green): the nearest and
 * farthest points of its outline along that line. `side` is how far off the line its nearest point is, in yards.
 * Null when the hazard is behind you.
 */
export function hazardYards(from: LatLon, to: LatLon, ring: Ring): { reach: number; carry: number; side: number } | null {
  const f = frame(from);
  const [tx, ty] = f.xy(to);
  const len = Math.hypot(tx, ty);
  if (!len) return null;
  const ux = tx / len;
  const uy = ty / len;
  let lo = Infinity;
  let hi = -Infinity;
  let side = Infinity;
  for (const p of ring) {
    const [x, y] = f.xy(ll(p));
    const along = x * ux + y * uy;
    lo = Math.min(lo, along);
    hi = Math.max(hi, along);
    side = Math.min(side, Math.abs(x * uy - y * ux));
  }
  if (hi <= 0) return null;
  return { reach: Math.round(Math.max(0, lo) / YD), carry: Math.round(hi / YD), side: Math.round(side / YD) };
}

/** Yards from a to b, rounded. */
export const yds = (a: LatLon, b: LatLon) => Math.round(yardsBetween(a, b));

/** Ring distances every 50 yards out to `max`. */
export const ringYards = (max: number) => Array.from({ length: Math.max(0, Math.floor(max / 50)) }, (_, i) => (i + 1) * 50);

/** Web Mercator metres for a point (EPSG:3857), for the USGS imagery request. */
export function mercator(p: LatLon): [number, number] {
  const R = 6378137;
  return [(R * p.lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (p.lat * Math.PI) / 360))];
}

/** USGS NAIP image of a lat/lon box (public domain, no key). */
export function naipUrl(sw: LatLon, ne: LatLon, w: number, h: number): string {
  const [x0, y0] = mercator(sw);
  const [x1, y1] = mercator(ne);
  return `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${x0.toFixed(1)},${y0.toFixed(1)},${x1.toFixed(1)},${y1.toFixed(1)}&bboxSR=3857&imageSR=3857&size=${w},${h}&format=jpg&f=image`;
}

/** A picture placed on the map: where to get it and the lat/lon box it covers. */
export type MapPic = { url: string; sw: LatLon; ne: LatLon };

/**
 * The sharp USGS pictures for one hole, worked out from the tee and green alone, so the scorecard can start loading
 * them as soon as you reach the hole and the map finds them already loaded. One for the whole hole (tee at the bottom,
 * green at the top, wide enough for a phone held upright) and one close up on the green. NAIP is about 0.6 m a pixel,
 * so 1400 pixels covers a long hole without wasting data.
 */
export function holePictures(tee: LatLon, green: LatLon): { hole: MapPic; green: MapPic } {
  const B = (bearing(tee, green) * Math.PI) / 180;
  const f = frame({ lat: (tee.lat + green.lat) / 2, lon: (tee.lon + green.lon) / 2 });
  const P = (p: LatLon): [number, number] => {
    const [e, n] = f.xy(p);
    return [e * Math.cos(B) - n * Math.sin(B), -(e * Math.sin(B) + n * Math.cos(B))];
  };
  const L = (X: number, Y: number): LatLon => f.ll(X * Math.cos(B) - Y * Math.sin(B), -(X * Math.sin(B) + Y * Math.cos(B)));
  const pic = (x: number, y: number, w: number, h: number, px: number): MapPic => {
    const c = [L(x, y), L(x + w, y), L(x, y + h), L(x + w, y + h)];
    const sw = { lat: Math.min(...c.map((q) => q.lat)), lon: Math.min(...c.map((q) => q.lon)) };
    const ne = { lat: Math.max(...c.map((q) => q.lat)), lon: Math.max(...c.map((q) => q.lon)) };
    const [ex0, ny0] = f.xy(sw);
    const [ex1, ny1] = f.xy(ne);
    const r = (ex1 - ex0) / (ny1 - ny0);
    return { url: naipUrl(sw, ne, r >= 1 ? px : Math.round(px * r), r >= 1 ? Math.round(px / r) : px), sw, ne };
  };
  const [tx, ty] = P(tee);
  const [gx, gy] = P(green);
  const top = gy - 60;
  const h = ty + 60 - top;
  const w = Math.max(h * 0.75, 120);
  return { hole: pic((tx + gx) / 2 - w / 2, top, w, h, 1400), green: pic(gx - 50, gy - 50, 100, 100, 700) };
}

const TILE_Z = 16; // the deepest zoom USGS serves its quick, ready-made picture tiles at (about 2.4 m a pixel)

/** The quick, rougher USGS picture tiles that cover a lat/lon box: they show at once while the sharp one loads. */
export function roughTiles(sw: LatLon, ne: LatLon, z = TILE_Z, google: GoogleSession | null = null): MapPic[] {
  // Outside the US (Panama) USGS has no photos: Google's aerial photos when switched on, else the OpenStreetMap drawing.
  if (!usgsCovers({ lat: (sw.lat + ne.lat) / 2, lon: (sw.lon + ne.lon) / 2 })) return google ? googleTiles(google, sw, ne) : osmTiles(sw, ne);
  const n = 2 ** z;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const ty = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const lonOf = (x: number) => (x / n) * 360 - 180;
  const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const out: MapPic[] = [];
  for (let y = ty(ne.lat); y <= ty(sw.lat); y++) {
    for (let x = tx(sw.lon); x <= tx(ne.lon); x++) {
      out.push({
        url: `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`,
        sw: { lat: latOf(y + 1), lon: lonOf(x) },
        ne: { lat: latOf(y), lon: lonOf(x + 1) },
      });
    }
  }
  return out.slice(0, 30);
}

export const USGS_CREDIT = 'Map services and data available from U.S. Geological Survey, National Geospatial Program.';

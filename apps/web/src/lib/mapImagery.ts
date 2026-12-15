/**
 * Which map pictures a place gets (Stephen, 2026-12-14). USGS aerial photos (and USGS elevations) cover only the US;
 * elsewhere (Panama) the maps show the OpenStreetMap drawing instead, credited "© OpenStreetMap contributors".
 * OpenStreetMap's tile rules: light use, the credit shown, no bulk downloading — only the tiles a person looks at.
 */
type LatLon = { lat: number; lon: number };

// [lon, lat] outlines, rough but enough to tell a course in the US from one in Mexico, Canada or Panama.
const LOWER_48: [number, number][] = [
  [-124.8, 48.5], [-123.2, 49.0], [-95.2, 49.4], [-89.6, 48.0], [-84.8, 46.6], [-82.4, 45.3], [-82.4, 42.0], [-79.0, 43.3],
  [-76.3, 44.2], [-74.7, 45.0], [-71.5, 45.0], [-69.2, 47.5], [-67.8, 47.1], [-66.9, 44.8], [-70.0, 41.0], [-75.5, 35.0],
  [-80.0, 32.0], [-79.8, 25.0], [-81.8, 24.3], [-83.0, 25.0], [-83.0, 29.5], [-89.0, 30.0], [-89.5, 28.8], [-94.0, 29.3],
  [-97.2, 25.8], [-99.5, 27.5], [-101.4, 29.8], [-102.4, 29.8], [-103.1, 29.0], [-104.5, 29.6], [-106.5, 31.8],
  [-108.2, 31.8], [-108.2, 31.3], [-111.1, 31.3], [-114.8, 32.5], [-117.1, 32.5], [-118.5, 33.7], [-120.6, 34.5], [-124.4, 40.4],
];
const BOXES = [
  { s: 51, n: 71.5, w: -170, e: -129.9 }, // Alaska
  { s: 18.8, n: 22.4, w: -160.5, e: -154.7 }, // Hawaii
  { s: 17.8, n: 18.6, w: -67.4, e: -65.2 }, // Puerto Rico
];

function inside(p: LatLon, ring: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** USGS has aerial photos (and elevations) here. */
export const usgsCovers = (p: LatLon): boolean => inside(p, LOWER_48) || BOXES.some((b) => p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e);

export const OSM_TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_CREDIT = '© OpenStreetMap contributors';

type Tile = { url: string; sw: LatLon; ne: LatLon };

/** The web-map tiles (z/x/y) covering a box, from a URL with {z}, {x} and {y} in it. */
function xyzTiles(template: string, sw: LatLon, ne: LatLon, z: number): Tile[] {
  const n = 2 ** z;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const ty = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const lonOf = (x: number) => (x / n) * 360 - 180;
  const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const out: Tile[] = [];
  for (let y = ty(ne.lat); y <= ty(sw.lat); y++) {
    for (let x = tx(sw.lon); x <= tx(ne.lon); x++) {
      out.push({ url: template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), sw: { lat: latOf(y + 1), lon: lonOf(x) }, ne: { lat: latOf(y), lon: lonOf(x + 1) } });
    }
  }
  return out;
}

/** The OpenStreetMap tiles covering a box, at zoom 17 (sharp enough to see a green), at most 30. */
export const osmTiles = (sw: LatLon, ne: LatLon, z = 17): Tile[] => xyzTiles(OSM_TILE, sw, ne, z).slice(0, 30);

/**
 * Google aerial photos for the players' hole map outside the US (Stephen, 2026-12-15), through Google's Map Tiles API:
 * a session from lib/googleMaps.ts, the browser key locked to the website. Only shown, never traced: Google's rules
 * forbid making map data from its photos, so the commissioner's course map stays the OpenStreetMap drawing.
 */
export type GoogleSession = { session: string; key: string };
export const GOOGLE_CREDIT = 'Google Maps';
export function googleTiles(g: GoogleSession, sw: LatLon, ne: LatLon): Tile[] {
  const url = `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(g.session)}&key=${encodeURIComponent(g.key)}`;
  for (let z = 19; z > 16; z--) {
    const t = xyzTiles(url, sw, ne, z);
    if (t.length <= 30) return t;
  }
  return xyzTiles(url, sw, ne, 16).slice(0, 30);
}

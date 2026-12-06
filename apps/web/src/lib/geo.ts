/** Distances on the course. Pure (tested). */
export type LatLon = { lat: number; lon: number };

const R_YARDS = 6371008.8 / 0.9144;

/** Great-circle distance in yards. */
export function yardsBetween(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_YARDS * Math.asin(Math.sqrt(s));
}

/** Rule of thumb: every 3 feet uphill plays a yard longer, downhill a yard shorter. */
export function playsLike(yards: number, climbFt: number): number {
  return Math.round(yards + climbFt / 3);
}

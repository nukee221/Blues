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

export type HoleGeo = {
  tee?: LatLon & { elevFt: number | null };
  green?: LatLon & { elevFt: number | null };
  /** Hole map (Batch 7 step 7): front and back placed by hand, the green outline and nearby bunkers and water. */
  front?: LatLon;
  back?: LatLon;
  greenRing?: [number, number][] | null;
  hazards?: { kind: 'bunker' | 'water'; ring: [number, number][] }[];
  courseId?: string;
};

/**
 * GPS reading for one hole: yards from the phone to the middle of the green, and "plays like" using the height
 * change. The phone's own height is guessed along the tee-to-green line (phones' GPS heights are poor, and this
 * works offline): at the tee it is the tee's height, halfway it is halfway between.
 */
export function gpsReading(me: LatLon, geo: HoleGeo): { toGreen: number; playsLike: number | null; teeToGreen: number | null } | null {
  if (!geo.green) return null;
  const toGreen = yardsBetween(me, geo.green);
  const teeToGreen = geo.tee ? yardsBetween(geo.tee, geo.green) : null;
  let pl: number | null = null;
  if (geo.green.elevFt != null && geo.tee?.elevFt != null && teeToGreen) {
    const along = Math.min(1, Math.max(0, 1 - toGreen / teeToGreen));
    const mine = geo.tee.elevFt + (geo.green.elevFt - geo.tee.elevFt) * along;
    pl = playsLike(toGreen, geo.green.elevFt - mine);
  }
  return { toGreen: Math.round(toGreen), playsLike: pl, teeToGreen: teeToGreen === null ? null : Math.round(teeToGreen) };
}

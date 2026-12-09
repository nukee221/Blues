import 'server-only';

const once = async (lat: number, lon: number, ms: number): Promise<number | null> => {
  const url = `https://epqs.nationalmap.gov/v1/json?x=${lon}&y=${lat}&units=Feet&wkid=4326&includeDate=false`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
    if (!res.ok) return null;
    const v = Number(((await res.json()) as { value?: unknown }).value);
    return Number.isFinite(v) && v > -1000 ? Math.round(v * 10) / 10 : null;
  } catch {
    return null;
  }
};

/**
 * Ground height in feet from the USGS Elevation Point Query Service (3DEP, 1 m where flown). One retry; null when
 * unavailable, or when `deadline` (ms since epoch) has passed.
 */
export async function usgsElevationFt(lat: number, lon: number, deadline = Date.now() + 20_000): Promise<number | null> {
  for (let i = 0; i < 2; i++) {
    const left = deadline - Date.now();
    if (left < 1000) return null;
    const v = await once(lat, lon, Math.min(10_000, left));
    if (v !== null) return v;
  }
  return null;
}

/**
 * Heights for many points, a few at a time: USGS times out when asked for 30+ at once (Cherokee, Dec 8: half came back
 * empty). Stops asking at `budgetMs`, so a slow USGS leaves nulls for "Look up missing elevations" instead of hanging.
 */
export async function usgsElevationsFt(points: { lat: number; lon: number }[], atOnce = 4, budgetMs = 45_000): Promise<(number | null)[]> {
  const deadline = Date.now() + budgetMs;
  const out: (number | null)[] = points.map(() => null);
  let next = 0;
  const worker = async () => {
    while (next < points.length) {
      const i = next++;
      out[i] = await usgsElevationFt(points[i]!.lat, points[i]!.lon, deadline);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, points.length) }, worker));
  return out;
}

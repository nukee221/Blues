import 'server-only';

/** Ground height in feet from the USGS Elevation Point Query Service (3DEP, 1 m where flown). Null when unavailable. */
export async function usgsElevationFt(lat: number, lon: number): Promise<number | null> {
  const url = `https://epqs.nationalmap.gov/v1/json?x=${lon}&y=${lat}&units=Feet&wkid=4326&includeDate=false`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    if (!res.ok) return null;
    const v = Number(((await res.json()) as { value?: unknown }).value);
    return Number.isFinite(v) && v > -1000 ? Math.round(v * 10) / 10 : null;
  } catch {
    return null;
  }
}

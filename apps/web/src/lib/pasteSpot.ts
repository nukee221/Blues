/**
 * A tee or green spot pasted from the Google Maps app (Stephen, 2026-12-15: outside the US there are no USGS photos to
 * tap on). Long-press a spot in Google Maps and it copies "8.95251, -79.63702"; the website shows 8°57'09.0"N 79°38'13.3"W;
 * a shared link has @8.95251,-79.63702 or ?q=8.95251,-79.63702. A person copies a few spots by hand: nothing is fetched.
 */
export type Spot = { lat: number; lon: number };

const ok = (lat: number, lon: number): Spot | null =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;

export function parseSpot(text: string): Spot | null {
  const s = decodeURIComponent(text.replace(/%(?![0-9A-Fa-f]{2})/g, '%25')).trim();
  // Degrees, minutes, seconds: 8°57'09.0"N 79°38'13.3"W
  const dms = s.match(/(\d+)°\s*(\d+)['′]\s*([\d.]+)["″]?\s*([NS])[\s,]+(\d+)°\s*(\d+)['′]\s*([\d.]+)["″]?\s*([EW])/i);
  if (dms) {
    const v = (d: string, m: string, sec: string, h: string) => (Number(d) + Number(m) / 60 + Number(sec) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
    return ok(v(dms[1]!, dms[2]!, dms[3]!, dms[4]!), v(dms[5]!, dms[6]!, dms[7]!, dms[8]!));
  }
  // Decimal degrees, at least 4 places (about 10 m): rougher can't be a tee or a green.
  const pair = /(-?\d{1,3}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/;
  const m = s.match(new RegExp(`@${pair.source}`)) ?? s.match(new RegExp(`[?&]q=${pair.source}`)) ?? s.match(pair);
  return m ? ok(Number(m[1]), Number(m[2])) : null;
}

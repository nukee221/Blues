/** Phone GPS fixes for the scorecard (GPS plan step 5). Pure (tested). */
export type Fix = { lat: number; lon: number; acc: number; at: number };

/** A fix worse than this (metres) is dropped while a better one from the last 10 seconds is on screen. */
export const POOR_M = 30;
/** After this long with no new fix, say the signal is weak (a phone standing still may send few fixes, so not too soon). */
export const WEAK_MS = 30_000;

/**
 * Keep the new fix? Yes for the first one, a better one, or when the last is over 10 s old. A poor fix (over 30 m) is
 * dropped while a better recent one is showing, and the numbers change at most once a second unless the fix improves.
 */
export function keepFix(prev: Fix | null, next: Fix): boolean {
  if (!prev) return true;
  const age = next.at - prev.at;
  if (age > 10_000) return true;
  if (next.acc > POOR_M && prev.acc <= next.acc) return false;
  // A reading within a second that is no sharper and hardly moved is jitter. A real move is always kept: the phone may not send another one.
  if (age < 1000 && next.acc >= prev.acc && metres(prev, next) < 3) return false;
  return true;
}

/** No fix for WEAK_MS (counting from when GPS was turned on if none yet). */
/** Weak: the fix on screen is poor (over 30 m), or none has come for 30 s. */
export const weakSignal = (last: Fix | null, onAt: number, now: number) => (last ? last.acc > POOR_M : false) || now - (last?.at ?? onAt) > WEAK_MS;

function metres(a: Fix, b: Fix): number {
  const y = (b.lat - a.lat) * 111_320;
  const x = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(x, y);
}

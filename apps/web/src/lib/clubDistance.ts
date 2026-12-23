/** Which yards the club advice uses on the everyday card (HQ #48). Pure (tested). */

/** A club is suggested only when the phone is sure of its place to 15 m, about 16 yards (Stephen, Dec 22, 2026). */
export const CLUB_ACC_M = 15;
/** Further than this from the green, the golfer isn't on the hole yet. */
export const FAR_YARDS = 700;

export type ClubDistance =
  | { yards: number; /** The phone's own place, or the one mapped tee point. */ from: 'live' | 'map'; /** A tee shot: the driver is allowed. */ tee: boolean }
  | { unsure: /** worse than 15 m */ 'rough' | /** poor (over 30 m) or no fix for 30 s */ 'weak' | /** the phone gave no accuracy */ 'unknown' };

export function clubDistance({ reading, mapped = reading?.teeToGreen ?? null, accM, weak, onTee }: {
  reading: { toGreen: number; playsLike: number | null; teeToGreen: number | null } | null;
  /** Tee to green on the map, for before the first fix. */
  mapped?: number | null;
  accM: number | null; weak: boolean; onTee: boolean;
}): ClubDistance | null {
  if (!reading || reading.toGreen > FAR_YARDS) return mapped ? { yards: mapped, from: 'map', tee: true } : null;
  if (weak) return { unsure: 'weak' };
  if (accM === null || !(accM > 0)) return { unsure: 'unknown' };
  if (accM > CLUB_ACC_M) return { unsure: 'rough' };
  return { yards: reading.playsLike ?? reading.toGreen, from: 'live', tee: onTee };
}

/** The phone's accuracy in yards, as on the ± line. */
export const accYards = (accM: number) => Math.max(1, Math.round(accM / 0.9144));

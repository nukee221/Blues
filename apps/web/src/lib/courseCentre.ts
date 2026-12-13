import { yardsBetween } from '@/lib/geo';

type LatLon = { lat: number; lon: number };

/** The middle of a course's placed tees and greens (or traced outline corners): where its map should open. */
export function middleOf(spots: LatLon[]): LatLon | null {
  if (!spots.length) return null;
  return { lat: spots.reduce((s, p) => s + p.lat, 0) / spots.length, lon: spots.reduce((s, p) => s + p.lon, 0) / spots.length };
}

/** About 2 miles: a saved course spot further than this from its own holes is wrong (e.g. "Use my location" at home). */
export const FAR_YARDS = 3500;

/**
 * Where a course's map should open: the middle of what's been placed on it, else its saved spot. A saved spot far
 * from its holes is ignored (Stephen, Dec 2026: Plantation's map opened at his home).
 */
export function mapStart(saved: LatLon | null, spots: LatLon[]): LatLon | null {
  const mid = middleOf(spots);
  if (!mid) return saved;
  if (!saved) return mid;
  return yardsBetween(saved, mid) > FAR_YARDS ? mid : saved;
}

/** A course with no spot yet can start next to a course with the same first two words in its name ("Goose Pond – Lake"). */
export function sameFamily(name: string, other: string): boolean {
  const two = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');
  const a = two(name);
  return a.split(' ').length === 2 && a === two(other);
}

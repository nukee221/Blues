import { round2 } from '@hgt/scoring';

/**
 * Points options (0045), chosen by the commissioner per event: no season points at all, individual points on top of
 * team points (LIV style: both are added up per player), and a multiplier (2 = double points, the last event of the
 * year). Pure.
 */
export type Award = { playerId: string; points: number };

export function withPointsOptions(main: Award[], extra: Award[], o: { multiplier?: number | string | null; noPoints?: boolean | null }): Award[] {
  if (o.noPoints) return [];
  const m = Number(o.multiplier) > 0 ? Number(o.multiplier) : 1;
  const sum = new Map<string, number>();
  for (const a of [...main, ...extra]) sum.set(a.playerId, (sum.get(a.playerId) ?? 0) + a.points);
  return [...sum.entries()].map(([playerId, points]) => ({ playerId, points: round2(points * m) }));
}

/** "330, 110, 90" -> [330, 110, 90]; blank -> null. Throws on anything that is not a list of numbers. */
export function parsePointsList(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) throw new Error('Points look like 330, 110, 90');
  return nums;
}

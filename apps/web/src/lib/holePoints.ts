/** How a hole's points read against the event's par points: better (birdie or better), par, bogey (some points), or none. */
export type PointsTone = 'better' | 'par' | 'bogey' | 'none' | 'empty';

export function pointsTone(points: number | null | undefined, parPoints: number): PointsTone {
  if (points == null) return 'empty';
  if (points > parPoints) return 'better';
  if (points === parPoints) return 'par';
  if (points > 0) return 'bogey';
  return 'none';
}

/** OUT (holes 1–9) and IN (10–18) totals of the holes played; null for a nine with nothing played. */
export function nines(holePoints: (number | null)[]): { out: number | null; in: number | null } {
  const sum = (from: number, to: number) => {
    const played = holePoints.slice(from, to).filter((p): p is number => p != null);
    return played.length ? played.reduce((a, b) => a + b, 0) : null;
  };
  return { out: sum(0, 9), in: sum(9, 18) };
}

export const FLIGHTS = ['A', 'B', 'C', 'D'] as const;
export type Flight = (typeof FLIGHTS)[number];

type Ranked = { playerId: string; position: number; tied: boolean };

/**
 * One flight's rows from a board already in finishing order: the rows whose player is in `flight`,
 * re-placed among themselves (ahead = a better overall position; equal overall positions stay tied).
 * Rows with no position (0: WD or not placed) keep 0.
 */
export function flightRows<T extends Ranked>(rows: T[], flights: Record<string, string>, flight: string): T[] {
  const mine = rows.filter((r) => flights[r.playerId] === flight);
  return mine.map((r) => {
    if (r.position <= 0) return r;
    const ahead = mine.filter((o) => o.position > 0 && o.position < r.position).length;
    const tied = mine.some((o) => o !== r && o.position === r.position);
    return { ...r, position: ahead + 1, tied };
  });
}

/** The flights in use, in order. */
export function flightsInUse(flights: Record<string, string>): Flight[] {
  const used = new Set(Object.values(flights));
  return FLIGHTS.filter((f) => used.has(f));
}

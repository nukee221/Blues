/** Pace by player: average round time from past rounds, to spot (and split up) slow players. */

/** 15+ minutes over the event's target on average, over 2+ timed rounds. */
export const SLOW_OVER = 15;
export const MIN_ROUNDS = 2;

/**
 * One group's round time scaled to 18 holes, or null when the card isn't complete or the time can't be
 * right (under 1:30 or over 8:00 for 18: scores entered long after, a wrong phone clock).
 */
export function roundMinutes(teeMs: number, finishedMs: number, holesScored: number, holesTotal: number): number | null {
  if (!holesTotal || holesScored < holesTotal) return null;
  const per18 = ((finishedMs - teeMs) / 60000) * (18 / holesTotal);
  return per18 >= 90 && per18 <= 480 ? Math.round(per18) : null;
}

export type PlayerPace = { rounds: number; avgMinutes: number; avgOver: number; slow: boolean };

/** Each player's average over the groups they played in (the whole group shares its time). */
export function summarizePace(rounds: { playerIds: string[]; minutes: number; target: number }[]): Map<string, PlayerPace> {
  const acc = new Map<string, { n: number; t: number; o: number }>();
  for (const r of rounds) {
    for (const pid of r.playerIds) {
      const a = acc.get(pid) ?? { n: 0, t: 0, o: 0 };
      a.n += 1;
      a.t += r.minutes;
      a.o += r.minutes - r.target;
      acc.set(pid, a);
    }
  }
  return new Map([...acc].map(([pid, a]) => {
    const avgOver = Math.round(a.o / a.n);
    return [pid, { rounds: a.n, avgMinutes: Math.round(a.t / a.n), avgOver, slow: a.n >= MIN_ROUNDS && avgOver >= SLOW_OVER }];
  }));
}

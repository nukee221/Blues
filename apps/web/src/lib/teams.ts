import { pairGroups, type PairingPlayer } from '@/lib/groups';

/**
 * Teams for a team event. 'balanced': players sorted by handicap index and dealt in a snake, so
 * the best is paired with the worst and teams come out even. 'random': shuffled. Sizes are as
 * even as possible (an odd field leaves one team a player short).
 */
export function drawTeams(
  players: PairingPlayer[],
  size: number,
  method: 'balanced' | 'random',
  rng: () => number = Math.random,
): string[][] {
  return pairGroups(players, { method, size }, rng);
}

/** "Tom Smith" + "Rick Edwards" -> "Smith/Edwards" (last names, in team order). */
export function teamName(names: string[]): string {
  if (names.length === 0) return 'Team';
  return names.map((n) => n.trim().split(/\s+/).pop() ?? n).join('/').slice(0, 60);
}

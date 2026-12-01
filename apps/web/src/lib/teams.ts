import { applyPairingRules, pairGroups, type PairingPlayer } from '@/lib/groups';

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

export type PartnerPick = { player: string; partner: string };

/**
 * "Players' picks": balanced teams, then players swapped (similar handicaps first) so that every
 * pick plays together. Picks that cannot all be met (e.g. two players picked the same partner in
 * teams of 2) come back in `unmet`.
 */
export function drawWithPicks(players: PairingPlayer[], size: number, picks: PartnerPick[]): { teams: string[][]; unmet: PartnerPick[] } {
  const seen = new Set<string>();
  const rules = picks
    .filter((p) => {
      const k = [p.player, p.partner].sort().join('|');
      if (seen.has(k)) return false; // a mutual pick is one rule
      seen.add(k);
      return true;
    })
    .map((p) => ({ a: p.player, b: p.partner, kind: 'together' as const }));
  const { groups, unmet } = applyPairingRules(drawTeams(players, size, 'balanced'), rules, Object.fromEntries(players.map((p) => [p.id, p.index])));
  return { teams: groups, unmet: unmet.map((r) => ({ player: r.a, partner: r.b })) };
}

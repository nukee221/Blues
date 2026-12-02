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

/**
 * "Teams Based On Points" (commissioner 2026-12-02): a snake draft from the season standings of the players signed up,
 * so with teams of 2 the leader plays with the last player, 2nd with second-to-last, and so on. Players without season
 * points come after everyone with points, lowest handicap first. A field that does not divide evenly leaves a team in
 * the middle of the standings a player short. Pure.
 */
export function drawByStandings(players: { id: string; points: number | null; index: number | null }[], size: number): string[][] {
  const order = [...players].sort((a, b) => {
    const pa = a.points ?? -Infinity, pb = b.points ?? -Infinity;
    if (pa !== pb) return pb - pa;
    return (a.index ?? 99) - (b.index ?? 99) || a.id.localeCompare(b.id);
  });
  const count = Math.max(1, Math.ceil(order.length / Math.max(1, size)));
  const teams: string[][] = Array.from({ length: count }, () => []);
  order.forEach((p, i) => {
    const round = Math.floor(i / count);
    const k = i % count;
    // A short last round still pairs from the bottom up: with 7 players, 1-7, 2-6, 3-5 and 4.
    const inRound = Math.min(count, order.length - round * count);
    teams[round % 2 === 0 ? k : inRound - 1 - k]!.push(p.id);
  });
  return teams.filter((t) => t.length > 0);
}

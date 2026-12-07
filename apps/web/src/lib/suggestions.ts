export type Reason = 'group' | 'club' | 'team' | 'event' | 'round' | 'clubmate';
export const REASON_TEXT: Record<Reason, string> = {
  group: 'Played in your group',
  club: 'Same home club',
  team: 'Teammate',
  event: 'Same upcoming event',
  round: 'Played a round with you',
  clubmate: 'On a club with you',
};
const WEIGHT: Record<Reason, number> = { group: 3, team: 3, round: 3, club: 2, clubmate: 2, event: 1 };

/**
 * "People you may know": everyone linked to the player by any reason, not the player and not already
 * followed, ranked by how strong the links are (group and team 3, home club 2, same upcoming event 1),
 * then by how many times they shared a group or team, then by name.
 */
export function suggestPeople(
  me: string,
  following: Set<string>,
  links: { playerId: string; reason: Reason }[],
  nameOf: (id: string) => string,
  limit = 8,
): { playerId: string; reasons: Reason[] }[] {
  const score = new Map<string, { score: number; times: number; reasons: Set<Reason> }>();
  for (const l of links) {
    if (l.playerId === me || following.has(l.playerId)) continue;
    const s = score.get(l.playerId) ?? { score: 0, times: 0, reasons: new Set<Reason>() };
    if (!s.reasons.has(l.reason)) s.score += WEIGHT[l.reason];
    s.reasons.add(l.reason);
    if (l.reason === 'group' || l.reason === 'team' || l.reason === 'round') s.times += 1;
    score.set(l.playerId, s);
  }
  return [...score.entries()]
    .sort(([a, x], [b, y]) => y.score - x.score || y.times - x.times || nameOf(a).localeCompare(nameOf(b)))
    .slice(0, limit)
    .map(([playerId, s]) => ({ playerId, reasons: (['group', 'team', 'club', 'event'] as Reason[]).filter((r) => s.reasons.has(r)) }));
}

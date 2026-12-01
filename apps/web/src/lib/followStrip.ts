/** A board row is followed when it is a followed player, or a team with a followed player on it. */
export function isFollowed(row: { playerId: string; members?: { playerId: string }[] }, following: Set<string>): boolean {
  return following.has(row.playerId) || (row.members ?? []).some((m) => following.has(m.playerId));
}

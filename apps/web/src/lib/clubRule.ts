/** The club-limit honor rule as players read it, or null when the event has no limit. */
export function clubRule(limit: number | null | undefined): string | null {
  if (limit == null) return null;
  return `${limit}-club event: each player may carry only ${limit} club${limit === 1 ? '' : 's'}. Honor rule.`;
}

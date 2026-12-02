/** The event settings a copy keeps (everything that describes how the event is played). */
export const COPY_COLUMNS = [
  'event_type', 'format', 'handicap_mode', 'allowance_pct', 'handicap_basis', 'match_strokes',
  'scoring', 'stableford_points', 'scores_per_hole', 'team_points', 'club_limit', 'max_score_kind', 'max_score_value', 'team_match',
  'team_hcp_method', 'team_hcp_pct1', 'team_hcp_pct2', 'bracket_type', 'pod_advance', 'team_size',
  'partner_choice', 'reminder_mode', 'reminder_time', 'field_limit',
  'rc_first_pick', 'rc_points_per_point', 'rc_winner_bonus',
] as const;

export type CopySource = Record<string, unknown> & { name: string };
export type CopyRound = { round_number: number; tee_id: string; kind: string };

/** "Masters" -> "Masters (copy)"; names over 80 characters are shortened to fit. */
export function copyName(name: string): string {
  const suffix = ' (copy)';
  return name.length + suffix.length > 80 ? `${name.slice(0, 80 - suffix.length)}${suffix}` : `${name}${suffix}`;
}

/**
 * The new event row and rounds of a copy: the settings above, a draft in `seasonId`, no dates and no
 * registration deadline. Rounds keep their number, tee and kind; per-match bracket rounds (kind
 * 'match', made for each match card) are not copied.
 */
export function eventCopy(src: CopySource, rounds: CopyRound[], seasonId: string) {
  const fields: Record<string, unknown> = { season_id: seasonId, name: copyName(src.name), status: 'draft', registration_deadline: null };
  for (const c of COPY_COLUMNS) if (c in src) fields[c] = src[c];
  const own = rounds.filter((r) => r.kind !== 'match').sort((a, b) => a.round_number - b.round_number);
  return { fields, rounds: own.map((r) => ({ round_number: r.round_number, tee_id: r.tee_id, kind: r.kind, play_date: null })) };
}

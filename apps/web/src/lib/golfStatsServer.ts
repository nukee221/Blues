import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { STAT_COLS, STAT_COLS_77, STAT_COLS_88, golfStats, hasStats, statsFromRow, type HoleStats, type StatRow, type StatRound, type StatsSummary } from '@/lib/golfStats';

const chunks = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** A player's stats: every finished tour and everyday round (as for the league handicap), with everyday hole stats (0063). */
export async function playerStats(admin: SupabaseClient, playerId: string): Promise<StatsSummary> {
  return golfStats(await playerStatRounds(admin, playerId));
}

/** Every finished round with its hole stats, practice rounds included (marked). Labels say "(practice)". */
export async function playerStatRounds(admin: SupabaseClient, playerId: string): Promise<StatRound[]> {
  // Both at once (speed, Dec 2026).
  const [rounds, { data: mine }] = await Promise.all([
    handicapRounds(admin, playerId, { practice: true }),
    admin.from('casual_round_players').select('id, round_id').eq('player_id', playerId),
  ]);
  const rowOf = new Map(((mine ?? []) as { id: string; round_id: string }[]).map((r) => [r.round_id, r.id]));
  const byRow = new Map<string, Map<number, HoleStats>>();
  for (const ids of chunks([...rowOf.values()])) {
    let { data, error } = await admin.from('casual_scores').select(`round_player_id, hole, ${STAT_COLS_88}`).in('round_player_id', ids);
    if (error) ({ data, error } = await admin.from('casual_scores').select(`round_player_id, hole, ${STAT_COLS_77}`).in('round_player_id', ids)); // before 0088
    if (error) ({ data, error } = await admin.from('casual_scores').select(`round_player_id, hole, ${STAT_COLS}`).in('round_player_id', ids)); // before 0077
    if (error) break; // before 0063
    for (const x of (data ?? []) as unknown as (StatRow & { round_player_id: string; hole: number })[]) {
      const st = statsFromRow(x);
      if (!hasStats(st)) continue;
      if (!byRow.has(x.round_player_id)) byRow.set(x.round_player_id, new Map());
      byRow.get(x.round_player_id)!.set(x.hole, st);
    }
  }
  const input: StatRound[] = rounds.map((r) => {
    const everyday = r.key.startsWith('everyday:');
    const st = everyday ? byRow.get(rowOf.get(r.key.slice('everyday:'.length)) ?? '') : undefined;
    return { key: r.key, date: r.date, order: r.order, practice: !!r.practice, label: r.practice ? `${r.label} (practice)` : r.label, name: r.label, tee: { rating: r.tee.rating, slope: r.tee.slope, name: r.tee.name }, everyday, holes: r.holes, gross: r.gross, stats: st ? r.holes.map((h) => st.get(h.number) ?? null) : undefined };
  });
  return input;
}

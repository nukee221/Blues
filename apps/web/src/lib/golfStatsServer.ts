import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { EMPTY_STATS, golfStats, type HoleStats, type StatRound, type StatsSummary } from '@/lib/golfStats';

const chunks = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** A player's stats: every finished tour and everyday round (as for the league handicap), with everyday hole stats (0063). */
export async function playerStats(admin: SupabaseClient, playerId: string): Promise<StatsSummary> {
  const rounds = await handicapRounds(admin, playerId);
  const { data: mine } = await admin.from('casual_round_players').select('id, round_id').eq('player_id', playerId);
  const rowOf = new Map(((mine ?? []) as { id: string; round_id: string }[]).map((r) => [r.round_id, r.id]));
  const byRow = new Map<string, Map<number, HoleStats>>();
  for (const ids of chunks([...rowOf.values()])) {
    const { data, error } = await admin.from('casual_scores').select('round_player_id, hole, putts, fairway, penalties, sand, up_down').in('round_player_id', ids);
    if (error) break; // before 0063
    for (const x of (data ?? []) as { round_player_id: string; hole: number; putts: number | null; fairway: HoleStats['fairway']; penalties: number | null; sand: boolean | null; up_down: boolean | null }[]) {
      if (x.putts === null && x.fairway === null && x.penalties === null && x.sand === null && x.up_down === null) continue;
      if (!byRow.has(x.round_player_id)) byRow.set(x.round_player_id, new Map());
      byRow.get(x.round_player_id)!.set(x.hole, { ...EMPTY_STATS, putts: x.putts, fairway: x.fairway, penalties: x.penalties, sand: x.sand, upDown: x.up_down });
    }
  }
  const input: StatRound[] = rounds.map((r) => {
    const everyday = r.key.startsWith('everyday:');
    const st = everyday ? byRow.get(rowOf.get(r.key.slice('everyday:'.length)) ?? '') : undefined;
    return { key: r.key, date: r.date, label: r.label, everyday, holes: r.holes, gross: r.gross, stats: st ? r.holes.map((h) => st.get(h.number) ?? null) : undefined };
  });
  return golfStats(input);
}

import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { seasonStandings } from '@hgt/scoring';
import { allRows } from '@/lib/allRows';

/** Spots in the Season Championship: the top 8 in season points, ties at 8th included. */
export const CHAMPIONSHIP_SPOTS = 8;

/**
 * Who qualifies for the season's Championship now (service role): the season standings over its
 * final events (the Championship itself does not count), top 8 with ties at 8th.
 */
export async function championshipQualifiers(admin: SupabaseClient, seasonId: string): Promise<Set<string>> {
  const { data: events, error } = await admin.from('events').select('id').eq('season_id', seasonId).eq('status', 'final').neq('event_type', 'championship');
  if (error) throw new Error(error.message);
  const ids = ((events ?? []) as { id: string }[]).map((e) => e.id);
  if (ids.length === 0) return new Set();
  const awards = await allRows((a, b) => admin.from('points_awards').select('event_id, player_id, points').in('event_id', ids).order('id').range(a, b));
  const rows = seasonStandings(
    (awards as { event_id: string; player_id: string; points: unknown }[]).map((a) => ({ eventId: a.event_id, playerId: a.player_id, points: Number(a.points) })),
    CHAMPIONSHIP_SPOTS,
  );
  return new Set(rows.filter((r) => r.qualified).map((r) => r.playerId));
}

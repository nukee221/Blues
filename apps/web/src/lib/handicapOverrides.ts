import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Players' rows with `handicap_index` replaced by the event's override (0025) where there is one.
 * Used wherever an event locks in handicaps (tee sheet, match cards).
 */
export async function withEventIndexes<T extends { id: string; handicap_index: number | string | null }>(
  admin: SupabaseClient,
  eventId: string,
  players: T[],
): Promise<T[]> {
  if (players.length === 0) return players;
  const { data, error } = await admin.from('handicap_overrides').select('player_id, handicap_index').eq('event_id', eventId).in('player_id', players.map((p) => p.id));
  if (error) throw new Error(error.message);
  const over = new Map(((data ?? []) as { player_id: string; handicap_index: number | string }[]).map((o) => [o.player_id, Number(o.handicap_index)]));
  return players.map((p) => (over.has(p.id) ? { ...p, handicap_index: over.get(p.id)! } : p));
}

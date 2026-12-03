import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { playingHandicap, type HandicapBasis } from '@hgt/scoring';
import { getTeeInfo } from '@/lib/courses';
import { withEventIndexes } from '@/lib/handicapOverrides';

/**
 * Lock in the round's handicaps (service role): every grouped player without one gets their index now (the event's
 * override first) and the playing handicap for this course, allowance and basis — as sending the tee sheet does.
 * Players already locked in keep theirs. Returns the names of players with no index (they stay at 0 for net).
 * Used when the commissioner types scores on the score sheet before (or without) sending the tee sheet.
 */
export async function lockInHandicaps(admin: SupabaseClient, roundId: string): Promise<{ locked: number; noIndex: string[] }> {
  const { data: round } = await admin.from('rounds').select('id, event_id, tee_id').eq('id', roundId).maybeSingle();
  if (!round) return { locked: 0, noIndex: [] };
  const { data: ev } = await admin.from('events').select('id, allowance_pct, handicap_basis').eq('id', round.event_id).maybeSingle();
  const { data: groups } = await admin.from('groups').select('id').eq('round_id', round.id);
  const gids = ((groups ?? []) as { id: string }[]).map((g) => g.id);
  if (!ev || gids.length === 0) return { locked: 0, noIndex: [] };
  const { data: members } = await admin.from('group_players').select('id, player_id, index_snapshot').in('group_id', gids);
  const todo = ((members ?? []) as { id: string; player_id: string; index_snapshot: number | null }[]).filter((m) => m.index_snapshot == null);
  if (todo.length === 0) return { locked: 0, noIndex: [] };
  const { data: ps } = await admin.from('players').select('id, name, handicap_index').in('id', todo.map((m) => m.player_id));
  const byId = new Map((await withEventIndexes(admin, ev.id as string, (ps ?? []) as { id: string; name: string; handicap_index: number | string | null }[])).map((p) => [p.id, p]));
  const tee = await getTeeInfo(round.tee_id as string, admin);
  let locked = 0;
  const noIndex: string[] = [];
  for (const m of todo) {
    const p = byId.get(m.player_id);
    const raw = p?.handicap_index;
    if (raw == null) { noIndex.push(p?.name ?? 'A player'); continue; }
    const index = Number(raw);
    const playing = playingHandicap(index, tee, ev.allowance_pct as number, ev.handicap_basis as HandicapBasis);
    const { error } = await admin.from('group_players').update({ index_snapshot: index, playing_handicap: playing }).eq('id', m.id);
    if (error) throw new Error(error.message);
    locked += 1;
  }
  return { locked, noIndex };
}

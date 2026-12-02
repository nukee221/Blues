import type { SupabaseClient } from '@supabase/supabase-js';

export type CtpMark = { groupId: string; hole: number; playerId: string; inches: number; updatedAt: string };
export type CtpLeader = { playerId: string; name: string; inches: number };

/** "8 ft 4 in", "11 in", "12 ft". */
export function formatDistance(inches: number): string {
  const ft = Math.floor(inches / 12);
  const inch = inches % 12;
  if (ft === 0) return `${inch} in`;
  return inch === 0 ? `${ft} ft` : `${ft} ft ${inch} in`;
}

/** The round's closest per hole: shortest distance; equal distances go to the one entered first. */
export function ctpLeaders(marks: CtpMark[]): Map<number, CtpMark> {
  const out = new Map<number, CtpMark>();
  for (const m of marks) {
    const cur = out.get(m.hole);
    if (!cur || m.inches < cur.inches || (m.inches === cur.inches && m.updatedAt < cur.updatedAt)) out.set(m.hole, m);
  }
  return out;
}

/** Every mark in a round (service role). */
export async function roundMarks(admin: SupabaseClient, roundId: string): Promise<CtpMark[]> {
  const { data: groups, error } = await admin.from('groups').select('id').eq('round_id', roundId);
  if (error) throw new Error(error.message);
  const ids = ((groups ?? []) as { id: string }[]).map((g) => g.id);
  if (ids.length === 0) return [];
  const { data, error: mErr } = await admin.from('ctp_marks').select('group_id, hole, player_id, inches, updated_at').in('group_id', ids);
  if (mErr) throw new Error(mErr.message);
  return ((data ?? []) as { group_id: string; hole: number; player_id: string; inches: number; updated_at: string }[]).map((m) => ({
    groupId: m.group_id, hole: m.hole, playerId: m.player_id, inches: m.inches, updatedAt: m.updated_at,
  }));
}

/** Leaders per hole with names, in hole order (service role). */
export async function roundLeaders(admin: SupabaseClient, roundId: string, holes: number[]): Promise<{ hole: number; leader: CtpLeader | null }[]> {
  const leaders = ctpLeaders(await roundMarks(admin, roundId));
  const ids = [...new Set([...leaders.values()].map((m) => m.playerId))];
  const { data } = ids.length ? await admin.from('public_players').select('id, name').in('id', ids) : { data: [] };
  const nameOf = new Map(((data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  return [...holes].sort((a, b) => a - b).map((hole) => {
    const m = leaders.get(hole);
    return { hole, leader: m ? { playerId: m.playerId, name: nameOf.get(m.playerId) ?? 'Player', inches: m.inches } : null };
  });
}

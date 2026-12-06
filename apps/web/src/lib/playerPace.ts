import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { centralInputToIso } from '@/lib/time';
import { roundMinutes, summarizePace, type PlayerPace } from '@/lib/paceHistory';

const chunks = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Every player's pace over the last `days` days (service-role client). Empty before migration 0059. */
export async function playerPace(admin: SupabaseClient, days = 365): Promise<Map<string, PlayerPace>> {
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const { data: fin, error } = await admin.rpc('group_finish_times', { since });
  if (error || !fin?.length) return new Map();
  const finish = fin as { group_id: string; holes: number; finished_at: string }[];
  const groups: { id: string; tee_time: string; play_date: string | null; group_players: { player_id: string; withdrawn: boolean | null }[]; rounds: { play_date: string | null; tee_id: string | null; event_id: string; events: { status: string } | null } | null }[] = [];
  for (const ids of chunks(finish.map((f) => f.group_id))) {
    const { data } = await admin.from('groups').select('id, tee_time, play_date, group_players(player_id, withdrawn), rounds(play_date, tee_id, event_id, events(status))').in('id', ids);
    groups.push(...((data ?? []) as unknown as typeof groups));
  }
  const teeIds = [...new Set(groups.map((g) => g.rounds?.tee_id).filter((t): t is string => !!t))];
  const holesOn = new Map<string, number>();
  for (const ids of chunks(teeIds)) {
    const { data } = await admin.from('holes').select('tee_id').in('tee_id', ids);
    for (const h of (data ?? []) as { tee_id: string }[]) holesOn.set(h.tee_id, (holesOn.get(h.tee_id) ?? 0) + 1);
  }
  // Target per event (0058); 4:15 when not set.
  const target = new Map<string, number>();
  for (const ids of chunks([...new Set(groups.map((g) => g.rounds?.event_id).filter((e): e is string => !!e))])) {
    const { data } = await admin.from('events').select('id, pace_minutes').in('id', ids);
    for (const e of (data ?? []) as { id: string; pace_minutes: number | null }[]) target.set(e.id, Number(e.pace_minutes ?? 255));
  }
  const byId = new Map(finish.map((f) => [f.group_id, f]));
  const rounds = groups.flatMap((g) => {
    const f = byId.get(g.id);
    const date = g.play_date ?? g.rounds?.play_date;
    const t = g.tee_time?.match(/^(\d{2}):(\d{2})/);
    if (!f || !date || !t || !g.rounds?.tee_id || g.rounds.events?.status === 'draft') return [];
    const teeMs = Date.parse(centralInputToIso(`${date}T${t[1]}:${t[2]}`));
    const minutes = roundMinutes(teeMs, Date.parse(f.finished_at), f.holes, holesOn.get(g.rounds.tee_id) ?? 18);
    if (minutes === null) return [];
    return [{ playerIds: g.group_players.filter((m) => !m.withdrawn).map((m) => m.player_id), minutes, target: target.get(g.rounds.event_id) ?? 255 }];
  });
  return summarizePace(rounds);
}

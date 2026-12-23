import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { centralToday } from '@/lib/home';
import { withLeft } from '@/lib/leftEarlyServer';

/** addedBy: who started an everyday round I'm in (not me), so Home says "Terry added you to a round · Join". */
export type InPlay = { href: string; course: string; detail: string; addedBy?: string };

const dayBefore = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

/**
 * Rounds I'm in the middle of, to get back to with one tap: everyday rounds not finished (from today or yesterday,
 * so a round started before midnight still shows), and today's tour group card while it isn't locked.
 */
export async function roundsInPlay(admin: SupabaseClient, playerId: string): Promise<InPlay[]> {
  const today = centralToday();
  // Everyday rounds and today's tour card are looked up at the same time (speed, Dec 2026).
  const everyday = async (): Promise<InPlay[]> => {
  const out: InPlay[] = [];
  const { data: mine } = await withLeft((x) => admin.from('casual_round_players').select(`round_id${x}` as string).eq('player_id', playerId));
  // Left early (0120): the round goes on without me.
  const ids = ((mine ?? []) as { round_id: string; left_after_hole?: number | null }[]).filter((r) => r.left_after_hole == null).map((r) => r.round_id);
  if (ids.length) {
    const { data } = await admin.from('casual_rounds').select('id, play_date, holes, created_by, tees(name, courses(name))')
      .in('id', ids).is('finished_at', null).gte('play_date', dayBefore(today)).order('created_at', { ascending: false }).limit(3);
    const rows = (data ?? []) as unknown as { id: string; holes: number; created_by: string; tees: { name: string; courses: { name: string } | null } | null }[];
    const others = [...new Set(rows.map((r) => r.created_by).filter((id) => id !== playerId))];
    const { data: ppl } = others.length ? await admin.from('players').select('id, name').in('id', others) : { data: [] };
    const nameOf = new Map(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name.split(' ')[0] ?? p.name]));
    for (const r of rows) {
      out.push({
        href: `/rounds/${r.id}`, course: r.tees?.courses?.name ?? 'Your round', detail: `${r.tees?.name ?? ''} tees · ${r.holes} holes`.replace(/^ tees · /, ''),
        ...(r.created_by !== playerId ? { addedBy: nameOf.get(r.created_by) ?? 'Someone' } : {}),
      });
    }
  }
  return out;
  };
  const tour = async (): Promise<InPlay[]> => {
  const out: InPlay[] = [];
  const { data: gp } = await admin.from('group_players').select('group_id, withdrawn').eq('player_id', playerId);
  const gids = ((gp ?? []) as { group_id: string; withdrawn: boolean | null }[]).filter((g) => !g.withdrawn).map((g) => g.group_id);
  if (gids.length) {
    const { data } = await admin.from('groups').select('code, play_date, locked, rounds(play_date, events(name), tees(courses(name)))')
      .in('id', gids).eq('locked', false).not('code', 'is', null);
    for (const g of (data ?? []) as unknown as { code: string; play_date: string | null; rounds: { play_date: string | null; events: { name: string } | null; tees: { courses: { name: string } | null } | null } | null }[]) {
      if ((g.play_date ?? g.rounds?.play_date) !== today) continue;
      out.push({ href: `/c/${g.code}`, course: g.rounds?.events?.name ?? 'Tour round', detail: `${g.rounds?.tees?.courses?.name ?? ''} · group card`.replace(/^ · /, '') });
    }
  }
  return out;
  };
  const [a, b] = await Promise.all([everyday(), tour()]);
  return [...a, ...b];
}

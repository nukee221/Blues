import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import { wolfBoard, type WolfSettings } from '@/lib/games/wolf';
import { groupLabel, groupsLinked, lastHoleText } from '@/lib/wolfGroups';

/** Wolf across groups (0084): which groups are together, what they show each other, and the reactions they got. */
type Admin = SupabaseClient;
type RoundRow = { id: string; tee_id: string; play_date: string; holes: 9 | 18; start_hole: 1 | 10; finished_at: string | null; created_by: string };
type RP = { id: string; round_id: string; player_id: string | null; guest_name: string | null; position: number };

export type OtherGroup = {
  roundId: string; label: string; finished: boolean; thru: number | null;
  standings: { name: string; points: number }[]; last: string | null;
};
export type Reaction = { id: string; from: string; emoji: string | null; body: string | null; hole: number | null; createdAt: string };

const ROUND_COLS = 'id, tee_id, play_date, holes, start_hole, finished_at, created_by';

/** The other groups playing wolf at this course today that share a club or the tour with this one. */
async function linkedRounds(admin: Admin, roundId: string): Promise<RoundRow[]> {
  const { data: me } = await admin.from('casual_rounds').select(ROUND_COLS).eq('id', roundId).maybeSingle();
  if (!me) return [];
  const mine = me as RoundRow;
  const { data: myTee } = await admin.from('tees').select('course_id').eq('id', mine.tee_id).maybeSingle();
  if (!myTee) return [];
  const { data: sameDay } = await admin.from('casual_rounds').select(ROUND_COLS).eq('play_date', mine.play_date).neq('id', roundId);
  const day = (sameDay ?? []) as RoundRow[];
  if (!day.length) return [];
  const { data: tees } = await admin.from('tees').select('id').eq('course_id', (myTee as { course_id: string }).course_id).in('id', [...new Set(day.map((r) => r.tee_id))]);
  const here = new Set(((tees ?? []) as { id: string }[]).map((t) => t.id));
  const cands = day.filter((r) => here.has(r.tee_id));
  if (!cands.length) return [];
  const { data: games } = await admin.from('casual_round_games').select('round_id').eq('kind', 'wolf').in('round_id', [roundId, ...cands.map((r) => r.id)]);
  const wolf = new Set(((games ?? []) as { round_id: string }[]).map((g) => g.round_id));
  if (!wolf.has(roundId)) return [];
  const others = cands.filter((r) => wolf.has(r.id));
  if (!others.length) return [];
  // Who is in each group: their clubs and whether anyone is on the tour.
  const { data: rps } = await admin.from('casual_round_players').select('round_id, player_id').in('round_id', [roundId, ...others.map((r) => r.id)]).not('player_id', 'is', null);
  const byRound = new Map<string, string[]>();
  for (const x of (rps ?? []) as { round_id: string; player_id: string }[]) byRound.set(x.round_id, [...(byRound.get(x.round_id) ?? []), x.player_id]);
  const pids = [...new Set([...byRound.values()].flat())];
  if (!pids.length) return [];
  const [{ data: ppl }, { data: cm }] = await Promise.all([
    admin.from('players').select('id, on_tour').in('id', pids),
    admin.from('club_members').select('player_id, club_id').eq('status', 'active').in('player_id', pids),
  ]);
  const tour = new Set(((ppl ?? []) as { id: string; on_tour: boolean }[]).filter((p) => p.on_tour !== false).map((p) => p.id));
  const clubsOf = new Map<string, string[]>();
  for (const c of (cm ?? []) as { player_id: string; club_id: string }[]) clubsOf.set(c.player_id, [...(clubsOf.get(c.player_id) ?? []), c.club_id]);
  const info = (id: string) => {
    const ps = byRound.get(id) ?? [];
    return { onTour: ps.some((p) => tour.has(p)), clubs: ps.flatMap((p) => clubsOf.get(p) ?? []) };
  };
  const meInfo = info(roundId);
  return others.filter((r) => groupsLinked(meInfo, info(r.id)));
}

/** Whether a group may send to another (both playing wolf, linked). */
export async function areLinked(admin: Admin, fromRound: string, toRound: string): Promise<boolean> {
  return (await linkedRounds(admin, fromRound)).some((r) => r.id === toRound);
}

/** Each linked group: its players' wolf points and its latest finished hole. */
export async function otherWolfGroups(admin: Admin, roundId: string): Promise<OtherGroup[]> {
  const rounds = await linkedRounds(admin, roundId);
  if (!rounds.length) return [];
  const ids = rounds.map((r) => r.id);
  const [{ data: rpsData }, { data: gm }] = await Promise.all([
    admin.from('casual_round_players').select('id, round_id, player_id, guest_name, position').in('round_id', ids).order('position'),
    admin.from('casual_round_games').select('round_id, settings').eq('kind', 'wolf').in('round_id', ids),
  ]);
  const rps = (rpsData ?? []) as RP[];
  const pids = [...new Set(rps.map((x) => x.player_id).filter((x): x is string => !!x))];
  const [{ data: ppl }, { data: sc }] = await Promise.all([
    pids.length ? admin.from('players').select('id, name').in('id', pids) : Promise.resolve({ data: [] }),
    rps.length ? admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rps.map((x) => x.id)) : Promise.resolve({ data: [] }),
  ]);
  const nameOfPlayer = new Map(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const scoreRows = (sc ?? []) as { round_player_id: string; hole: number; gross: number }[];
  const out: OtherGroup[] = [];
  for (const r of rounds) {
    const settings = ((gm ?? []) as { round_id: string; settings: WolfSettings }[]).find((g) => g.round_id === r.id)?.settings;
    if (!settings) continue;
    const tee = await getTeeInfo(r.tee_id, admin);
    const holes = roundHoles(tee.holes, r.holes, r.start_hole);
    const players = rps.filter((x) => x.round_id === r.id);
    const name = (x: RP) => (x.player_id ? nameOfPlayer.get(x.player_id) ?? 'Player' : x.guest_name ?? 'Guest');
    const scores: Record<string, (number | null)[]> = Object.fromEntries(players.map((x) => [x.id, holes.map(() => null)]));
    for (const s of scoreRows) {
      const i = holes.findIndex((h) => h.number === s.hole);
      if (i >= 0 && scores[s.round_player_id]) scores[s.round_player_id]![i] = s.gross;
    }
    const board = wolfBoard(holes, players.map((x) => ({ id: x.id })), scores, { ...settings, picks: settings.picks ?? {} });
    const names = new Map(players.map((x) => [x.id, name(x)]));
    const done = holes.map((_, i) => players.length > 0 && players.every((x) => scores[x.id]![i] != null));
    const lastDone = done.lastIndexOf(true);
    out.push({
      roundId: r.id,
      label: groupLabel(players.map(name)),
      finished: !!r.finished_at,
      thru: lastDone >= 0 ? holes[lastDone]!.number : null,
      standings: board.order.map((id) => ({ name: names.get(id) ?? 'Player', points: board.totals[id] ?? 0 })).sort((a, b) => b.points - a.points),
      last: lastHoleText(board.holes, (id) => names.get(id) ?? 'Player'),
    });
  }
  return out;
}

/** The latest hole a group has finished (every player scored), for "on hole 7". */
export async function latestHole(admin: Admin, roundId: string): Promise<number | null> {
  const { data: r } = await admin.from('casual_rounds').select('tee_id, holes, start_hole').eq('id', roundId).maybeSingle();
  if (!r) return null;
  const row = r as { tee_id: string; holes: 9 | 18; start_hole: 1 | 10 };
  const holes = roundHoles((await getTeeInfo(row.tee_id, admin)).holes, row.holes, row.start_hole);
  const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', roundId);
  const ids = ((rps ?? []) as { id: string }[]).map((x) => x.id);
  if (!ids.length) return null;
  const { data: sc } = await admin.from('casual_scores').select('round_player_id, hole').in('round_player_id', ids);
  const have = (sc ?? []) as { round_player_id: string; hole: number }[];
  let last: number | null = null;
  for (const h of holes) if (ids.every((id) => have.some((s) => s.round_player_id === id && s.hole === h.number))) last = h.number;
  return last;
}

/** Reactions a group got, newest first (before 0084: none). */
export async function reactionsFor(admin: Admin, roundIds: string[]): Promise<Map<string, Reaction[]>> {
  const out = new Map<string, Reaction[]>();
  if (!roundIds.length) return out;
  const { data, error } = await admin.from('round_reactions').select('id, round_id, emoji, body, hole, created_at, players(name)').in('round_id', roundIds).order('created_at', { ascending: false }).limit(500);
  if (error) return out;
  for (const x of (data ?? []) as unknown as { id: string; round_id: string; emoji: string | null; body: string | null; hole: number | null; created_at: string; players: { name: string } | null }[]) {
    out.set(x.round_id, [...(out.get(x.round_id) ?? []), { id: x.id, from: x.players?.name ?? 'Someone', emoji: x.emoji, body: x.body, hole: x.hole, createdAt: x.created_at }]);
  }
  return out;
}

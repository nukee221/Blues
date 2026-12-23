import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import { withLeft } from '@/lib/leftEarlyServer';
import { pastLeft, playOrder } from '@/lib/roundCompletion';
import { loadCard } from '@/lib/cardData';
import { groupLabel, groupsLinked } from '@/lib/groupReactions';
import { gameLines, lastHoleBest, scoreLine } from '@/lib/groupGames';
import type { ScrambleScores, ScrambleSettings } from '@/lib/games/scramble';

/**
 * Other groups (0084, 0085): which groups are out together, what they show each other, and the reactions they got.
 *   Everyday rounds: same course, same day, both playing a game, sharing an active club or both with a tour player.
 *   Tour events: the other groups in the same tour round.
 */
type Admin = SupabaseClient;
type RoundRow = { id: string; tee_id: string; play_date: string; holes: 9 | 18; start_hole: 1 | 10; finished_at: string | null; created_by: string };
type RP = { id: string; round_id: string; player_id: string | null; guest_name: string | null; position: number; left_after_hole?: number | null };

/** A group as another group sees it. `id` is the everyday round or the tour group. */
export type OtherGroup = { id: string; label: string; finished: boolean; thru: number | null; lines: string[]; last: string | null };
export type Reaction = { id: string; from: string; emoji: string | null; body: string | null; hole: number | null; createdAt: string };

const ROUND_COLS = 'id, tee_id, play_date, holes, start_hole, finished_at, created_by';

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
  const { data: games } = await admin.from('casual_round_games').select('round_id').in('round_id', [roundId, ...cands.map((r) => r.id)]);
  const playing = new Set(((games ?? []) as { round_id: string }[]).map((g) => g.round_id));
  if (!playing.has(roundId)) return [];
  const others = cands.filter((r) => playing.has(r.id));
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

/** Whether an everyday group may send to another. */
export async function areLinked(admin: Admin, fromRound: string, toRound: string): Promise<boolean> {
  return (await linkedRounds(admin, fromRound)).some((r) => r.id === toRound);
}

/** Each linked everyday group: a line per game, thru, and its last hole's best score. */
export async function otherGroups(admin: Admin, roundId: string): Promise<OtherGroup[]> {
  const rounds = await linkedRounds(admin, roundId);
  if (!rounds.length) return [];
  const ids = rounds.map((r) => r.id);
  const [{ data: rpsData }, { data: gm }] = await Promise.all([
    withLeft((x) => admin.from('casual_round_players').select(`id, round_id, player_id, guest_name, position${x}` as string).in('round_id', ids).order('position')),
    admin.from('casual_round_games').select('id, round_id, kind, settings').in('round_id', ids),
  ]);
  const rps = (rpsData ?? []) as RP[];
  const games = (gm ?? []) as { id: string; round_id: string; kind: string; settings: unknown }[];
  const pids = [...new Set(rps.map((x) => x.player_id).filter((x): x is string => !!x))];
  const scrIds = games.filter((g) => g.kind === 'scramble').map((g) => g.id);
  const [{ data: ppl }, { data: sc }, { data: ss }] = await Promise.all([
    pids.length ? admin.from('players').select('id, name').in('id', pids) : Promise.resolve({ data: [] }),
    rps.length ? admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rps.map((x) => x.id)) : Promise.resolve({ data: [] }),
    scrIds.length ? admin.from('casual_game_scores').select('game_id, team, hole, score, drive').in('game_id', scrIds) : Promise.resolve({ data: [] }),
  ]);
  const nameOfPlayer = new Map(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const scoreRows = (sc ?? []) as { round_player_id: string; hole: number; gross: number }[];
  const scrRows = (ss ?? []) as { game_id: string; team: number; hole: number; score: number; drive: string | null }[];
  const out: OtherGroup[] = [];
  for (const r of rounds) {
    const tee = await getTeeInfo(r.tee_id, admin);
    const holes = roundHoles(tee.holes, r.holes, r.start_hole);
    const order = playOrder(holes, r.start_hole);
    const leftAfter = new Map(rps.filter((x) => x.round_id === r.id).map((x) => [x.id, x.left_after_hole ?? null]));
    const players = rps.filter((x) => x.round_id === r.id).map((x) => ({ id: x.id, name: x.player_id ? nameOfPlayer.get(x.player_id) ?? 'Player' : x.guest_name ?? 'Guest' }));
    const scores: Record<string, (number | null)[]> = Object.fromEntries(players.map((x) => [x.id, holes.map(() => null)]));
    for (const s of scoreRows) {
      const i = holes.findIndex((h) => h.number === s.hole);
      if (i >= 0 && scores[s.round_player_id] && !pastLeft(order, leftAfter.get(s.round_player_id), s.hole)) scores[s.round_player_id]![i] = s.gross;
    }
    const mine = games.filter((g) => g.round_id === r.id);
    const scr = mine.find((g) => g.kind === 'scramble');
    const scramble: ScrambleScores = {};
    if (scr) {
      const n = (scr.settings as ScrambleSettings).teams.length;
      for (let t = 0; t < n; t++) scramble[t] = { score: holes.map(() => null), drive: holes.map(() => null) };
      for (const x of scrRows.filter((x) => x.game_id === scr.id)) {
        const i = holes.findIndex((h) => h.number === x.hole);
        if (i >= 0 && scramble[x.team]) { scramble[x.team]!.score[i] = x.score; scramble[x.team]!.drive[i] = x.drive; }
      }
    }
    const best = lastHoleBest(holes, players, scores, new Set(players.filter((p) => leftAfter.get(p.id) != null).map((p) => p.id)));
    out.push({ id: r.id, label: groupLabel(players.map((p) => p.name)), finished: !!r.finished_at, thru: best.thru, lines: gameLines(mine, holes, players, scores, scramble), last: best.text });
  }
  return out;
}

/** The latest hole an everyday group has finished (everyone still playing has scored), for "on hole 7". */
export async function latestHole(admin: Admin, roundId: string): Promise<number | null> {
  const { data: r } = await admin.from('casual_rounds').select('tee_id, holes, start_hole').eq('id', roundId).maybeSingle();
  if (!r) return null;
  const row = r as { tee_id: string; holes: 9 | 18; start_hole: 1 | 10 };
  const holes = roundHoles((await getTeeInfo(row.tee_id, admin)).holes, row.holes, row.start_hole);
  const { data: rps } = await withLeft((x) => admin.from('casual_round_players').select(`id${x}` as string).eq('round_id', roundId));
  const ids = ((rps ?? []) as { id: string; left_after_hole?: number | null }[]).filter((x) => x.left_after_hole == null).map((x) => x.id);
  if (!ids.length) return null;
  const { data: sc } = await admin.from('casual_scores').select('round_player_id, hole').in('round_player_id', ids);
  const have = (sc ?? []) as { round_player_id: string; hole: number }[];
  let last: number | null = null;
  for (const h of holes) if (ids.every((id) => have.some((s) => s.round_player_id === id && s.hole === h.number))) last = h.number;
  return last;
}

/** A tour group as the others see it (label, players' scores to par, its last hole). */
async function tourGroupView(admin: Admin, g: { id: string; round_id: string; signed_at: string | null; locked: boolean }): Promise<OtherGroup> {
  const card = await loadCard(admin, g);
  const players = card.players.filter((p) => !p.withdrawn).map((p) => ({ id: p.id, name: p.name, hcp: p.playingHandicap }));
  const holes = card.holes;
  const scores = Object.fromEntries(players.map((p) => [p.id, (card.scores[p.id] ?? []).slice(0, holes.length)]));
  const best = lastHoleBest(holes, players, scores);
  const net = card.event.handicapMode === 'net';
  return {
    id: g.id, label: groupLabel(players.map((p) => p.name)), finished: g.locked || !!g.signed_at, thru: best.thru,
    lines: [`${card.event.name}${net ? ' (net)' : ''}: ${scoreLine(holes, players, scores, net)}`], last: best.text,
  };
}

/** The other groups in a tour group's round. */
export async function otherTourGroups(admin: Admin, groupId: string): Promise<OtherGroup[]> {
  const { data: me } = await admin.from('groups').select('round_id').eq('id', groupId).maybeSingle();
  if (!me) return [];
  const { data } = await admin.from('groups').select('id, round_id, signed_at, locked, tee_time').eq('round_id', (me as { round_id: string }).round_id).neq('id', groupId).order('tee_time');
  const groups = (data ?? []) as { id: string; round_id: string; signed_at: string | null; locked: boolean }[];
  return Promise.all(groups.map((g) => tourGroupView(admin, g)));
}

/** The latest hole a tour group has finished, and its label (players' names). */
export async function tourGroupInfo(admin: Admin, groupId: string): Promise<{ hole: number | null; label: string }> {
  const { data: g } = await admin.from('groups').select('id, round_id, signed_at, locked').eq('id', groupId).maybeSingle();
  if (!g) return { hole: null, label: 'A group' };
  const v = await tourGroupView(admin, g as { id: string; round_id: string; signed_at: string | null; locked: boolean });
  return { hole: v.thru, label: v.label };
}

/** Reactions groups got, newest first, by everyday round or tour group (before 0084 / 0085: none). */
export async function reactionsFor(admin: Admin, ids: string[], by: 'round_id' | 'group_id' = 'round_id'): Promise<Map<string, Reaction[]>> {
  const out = new Map<string, Reaction[]>();
  if (!ids.length) return out;
  const cols = by === 'round_id' ? 'id, round_id, emoji, body, hole, created_at, players(name)' : 'id, group_id, emoji, body, hole, created_at, from_label, players(name)';
  const { data, error } = await admin.from('round_reactions').select(cols).in(by, ids).order('created_at', { ascending: false }).limit(500);
  if (error) return out;
  for (const x of (data ?? []) as unknown as Record<string, unknown>[]) {
    const key = x[by] as string;
    const from = (by === 'group_id' ? (x.from_label as string | null) : null) ?? (x.players as { name: string } | null)?.name ?? (x.from_label as string | null) ?? 'Someone';
    out.set(key, [...(out.get(key) ?? []), { id: x.id as string, from, emoji: x.emoji as string | null, body: x.body as string | null, hole: x.hole as number | null, createdAt: x.created_at as string }]);
  }
  return out;
}

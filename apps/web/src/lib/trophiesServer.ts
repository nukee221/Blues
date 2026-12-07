import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleInfo } from '@hgt/scoring';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { newMoments, placesFromPoints, type Extras, type Moment, type TourPlace, type TrophyRound } from '@/lib/trophies';
import { gameWinners } from '@/lib/games/winners';
import type { ScrambleScores, ScrambleSettings } from '@/lib/games/scramble';

/** Trophy room loaders (Batch 7 step 5). Service-role client. */
type Admin = SupabaseClient;
const chunks = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Every finished round that counts (as for the handicap), with the course, the handicap played off and putts. */
export async function trophyRounds(admin: Admin, playerId: string): Promise<TrophyRound[]> {
  const rounds = await handicapRounds(admin, playerId);
  const tourIds = rounds.filter((r) => r.key.startsWith('tour:')).map((r) => r.key.slice(5));
  const dayIds = rounds.filter((r) => r.key.startsWith('everyday:')).map((r) => r.key.slice(9));
  const course = new Map<string, string>();
  const hcp = new Map<string, number | null>();
  const putts = new Map<string, Map<number, number | null>>();
  for (const ids of chunks(tourIds)) {
    const [{ data: gs }, { data: gp }] = await Promise.all([
      admin.from('groups').select('id, rounds(tees(courses(name)))').in('id', ids),
      admin.from('group_players').select('group_id, playing_handicap').eq('player_id', playerId).in('group_id', ids),
    ]);
    for (const g of (gs ?? []) as unknown as { id: string; rounds: { tees: { courses: { name: string } | null } | null } | null }[]) course.set(`tour:${g.id}`, g.rounds?.tees?.courses?.name ?? 'Tour round');
    for (const x of (gp ?? []) as { group_id: string; playing_handicap: number | null }[]) hcp.set(`tour:${x.group_id}`, x.playing_handicap);
  }
  for (const ids of chunks(dayIds)) {
    const { data: rows } = await admin.from('casual_round_players').select('id, round_id, course_handicap').eq('player_id', playerId).in('round_id', ids);
    const list = (rows ?? []) as { id: string; round_id: string; course_handicap: number | null }[];
    for (const x of list) hcp.set(`everyday:${x.round_id}`, x.course_handicap);
    const keyOf = new Map(list.map((x) => [x.id, `everyday:${x.round_id}`]));
    const { data: ps, error } = await admin.from('casual_scores').select('round_player_id, hole, putts').in('round_player_id', list.map((x) => x.id));
    if (!error) for (const p of (ps ?? []) as { round_player_id: string; hole: number; putts: number | null }[]) {
      const k = keyOf.get(p.round_player_id)!;
      if (!putts.has(k)) putts.set(k, new Map());
      putts.get(k)!.set(p.hole, p.putts);
    }
  }
  return rounds.map((r) => {
    const everyday = r.key.startsWith('everyday:');
    const pm = putts.get(r.key);
    const pl = pm ? r.holes.map((h) => pm.get(h.number) ?? null) : null;
    return {
      key: r.key, date: r.date, order: r.order, label: r.label, course: everyday ? r.label : course.get(r.key) ?? r.label,
      kind: everyday ? 'everyday' : 'tour', holes: r.holes, gross: r.gross, hcp: hcp.get(r.key) ?? null,
      putts: pl && pl.some((x) => x !== null) ? pl : null,
    } satisfies TrophyRound;
  });
}

/** Tour places (from the season points of finished events), game wins in everyday rounds, and the tour events played. */
export async function trophyExtras(admin: Admin, playerId: string): Promise<Extras> {
  const { data: evs } = await admin.from('events').select('id, name, rounds(play_date)').eq('status', 'final');
  const events = ((evs ?? []) as unknown as { id: string; name: string; rounds: { play_date: string | null }[] }[])
    .map((e) => ({ id: e.id, name: e.name, date: e.rounds.map((r) => r.play_date).filter((d): d is string => !!d).sort()[0] ?? '' }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const { data: mine } = await admin.from('points_awards').select('event_id').eq('player_id', playerId);
  const played = new Set(((mine ?? []) as { event_id: string }[]).map((x) => x.event_id));
  const places: TourPlace[] = [];
  for (const ids of chunks(events.filter((e) => played.has(e.id)).map((e) => e.id))) {
    const { data: aw } = await admin.from('points_awards').select('event_id, player_id, points').in('event_id', ids);
    const rows = (aw ?? []) as { event_id: string; player_id: string; points: number | string }[];
    for (const id of ids) {
      const p = placesFromPoints(rows.filter((x) => x.event_id === id).map((x) => ({ player_id: x.player_id, points: Number(x.points) }))).get(playerId);
      const e = events.find((x) => x.id === id)!;
      if (p) places.push({ eventId: id, name: e.name, date: e.date, place: p });
    }
  }
  return { places, gameWins: await gameWins(admin, playerId), tourEvents: events.map((e) => ({ date: e.date, played: played.has(e.id) })) };
}

/** Games won in finished everyday rounds, by kind. */
export async function gameWins(admin: Admin, playerId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const { data: mine } = await admin.from('casual_round_players').select('id, round_id').eq('player_id', playerId);
  const rows = (mine ?? []) as { id: string; round_id: string }[];
  if (!rows.length) return out;
  const myRow = new Map(rows.map((r) => [r.round_id, r.id]));
  const games: { id: string; round_id: string; kind: string; settings: unknown }[] = [];
  for (const ids of chunks(rows.map((r) => r.round_id))) {
    const { data, error } = await admin.from('casual_round_games').select('id, round_id, kind, settings').in('round_id', ids);
    if (error) return out; // before 0068
    games.push(...((data ?? []) as typeof games));
  }
  const roundIds = [...new Set(games.map((g) => g.round_id))];
  if (!roundIds.length) return out;
  const { data: rs } = await admin.from('casual_rounds').select('id, holes, start_hole, tee_id').in('id', roundIds).not('finished_at', 'is', null);
  for (const r of (rs ?? []) as { id: string; holes: 9 | 18; start_hole: 1 | 10; tee_id: string }[]) {
    const tee = await getTeeInfo(r.tee_id, admin).catch(() => null);
    if (!tee) continue;
    const holes: HoleInfo[] = roundHoles(tee.holes, r.holes, r.start_hole);
    const { data: ps } = await admin.from('casual_round_players').select('id').eq('round_id', r.id).order('position');
    const players = (ps ?? []) as { id: string }[];
    const { data: sc } = await admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', players.map((p) => p.id));
    const scores: Record<string, (number | null)[]> = Object.fromEntries(players.map((p) => [p.id, holes.map(() => null)]));
    for (const s of (sc ?? []) as { round_player_id: string; hole: number; gross: number }[]) {
      const i = holes.findIndex((h) => h.number === s.hole);
      if (i >= 0 && scores[s.round_player_id]) scores[s.round_player_id]![i] = s.gross;
    }
    for (const g of games.filter((x) => x.round_id === r.id)) {
      let scr: ScrambleScores | undefined;
      if (g.kind === 'scramble') {
        scr = {};
        const n = (g.settings as ScrambleSettings).teams.length;
        for (let t = 0; t < n; t++) scr[t] = { score: holes.map(() => null), drive: holes.map(() => null) };
        const { data: ss } = await admin.from('casual_game_scores').select('team, hole, score').eq('game_id', g.id);
        for (const x of (ss ?? []) as { team: number; hole: number; score: number }[]) {
          const i = holes.findIndex((h) => h.number === x.hole);
          if (i >= 0 && scr[x.team]) scr[x.team]!.score[i] = x.score;
        }
      }
      if (gameWinners(g.kind, g.settings, holes, players, scores, scr).includes(myRow.get(r.id)!)) out[g.kind] = (out[g.kind] ?? 0) + 1;
    }
  }
  return out;
}

/** Moments from my recent rounds (last 30 days) that I haven't answered yet: "share to your feed?" */
export async function momentsToAsk(admin: Admin, playerId: string, rounds: TrophyRound[]): Promise<(Moment & { roundKey: string; date: string })[]> {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const recent = rounds.filter((r) => r.date >= since);
  if (!recent.length) return [];
  const { data, error } = await admin.from('trophy_shares').select('round_key, moment').eq('player_id', playerId).in('round_key', recent.map((r) => r.key));
  if (error) return []; // before 0076
  const done = new Set(((data ?? []) as { round_key: string; moment: string }[]).map((x) => `${x.round_key}|${x.moment}`));
  return recent.flatMap((r) => newMoments(rounds, r.key).filter((m) => !done.has(`${r.key}|${m.id}`)).map((m) => ({ ...m, roundKey: r.key, date: r.date })))
    .sort((a, b) => b.date.localeCompare(a.date));
}

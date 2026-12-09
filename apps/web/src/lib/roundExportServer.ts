import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import { roundForMe } from '@/lib/casualRoundServer';
import { playerStatRounds } from '@/lib/golfStatsServer';
import { STAT_COLS, STAT_COLS_77, STAT_COLS_88, statsFromRow, type HoleStats, type StatRow } from '@/lib/golfStats';
import type { PlayedWeather } from '@/lib/weather';
import type { ExportRound, ExportWho } from '@/lib/roundExport';

type Admin = SupabaseClient;

export const weatherText = (w: PlayedWeather | null | undefined) =>
  w ? [`${Math.round(w.tempF)}°F`, `wind ${Math.round(w.windMph)} mph${w.windDir ? ` ${w.windDir}` : ''}${w.gustMph ? `, gusts ${Math.round(w.gustMph)}` : ''}`, w.rainIn ? `${w.rainIn} in rain` : null, w.summary].filter(Boolean).join(', ') : null;

async function statsOf(admin: Admin, rowId: string): Promise<Map<number, HoleStats>> {
  let { data, error } = await admin.from('casual_scores').select(`hole, ${STAT_COLS_88}`).eq('round_player_id', rowId);
  if (error) ({ data, error } = await admin.from('casual_scores').select(`hole, ${STAT_COLS_77}`).eq('round_player_id', rowId)); // before 0088
  if (error) ({ data, error } = await admin.from('casual_scores').select(`hole, ${STAT_COLS}`).eq('round_player_id', rowId)); // before 0077
  return new Map(error ? [] : ((data ?? []) as unknown as (StatRow & { hole: number })[]).map((x) => [x.hole, statsFromRow(x)]));
}

/**
 * One everyday round I'm in, for export. "group" adds the others' scores (never their hole stats: those are theirs).
 * Null when I'm not in the round.
 */
export async function exportCasualRound(admin: Admin, roundId: string, playerId: string, who: ExportWho): Promise<ExportRound | null> {
  const r = await roundForMe(admin, roundId, playerId);
  if (!r) return null;
  const [tee, { data: teeRow }, { data: yardRows }, { data: rps }, extra] = await Promise.all([
    getTeeInfo(r.tee_id, admin),
    admin.from('tees').select('name, rating, slope, courses(name)').eq('id', r.tee_id).maybeSingle(),
    admin.from('holes').select('number, yards').eq('tee_id', r.tee_id),
    admin.from('casual_round_players').select('id, player_id, guest_name, course_handicap, position').eq('round_id', r.id).order('position'),
    admin.from('casual_rounds').select('practice, weather').eq('id', r.id).maybeSingle().then((x) => (x.error ? { data: null } : x)),
  ]);
  const yards = new Map(((yardRows ?? []) as { number: number; yards: number | null }[]).map((h) => [h.number, h.yards ?? null]));
  const holes = roundHoles(tee.holes, r.holes, r.start_hole);
  const all = (rps ?? []) as { id: string; player_id: string | null; guest_name: string | null; course_handicap: number | null }[];
  const list = who === 'group' ? all : all.filter((x) => x.player_id === playerId);
  const ids = list.map((x) => x.player_id).filter((x): x is string => !!x);
  const [{ data: ppl }, { data: sc }] = await Promise.all([
    ids.length ? admin.from('players').select('id, name').in('id', ids) : Promise.resolve({ data: [] }),
    list.length ? admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', list.map((x) => x.id)) : Promise.resolve({ data: [] }),
  ]);
  const nameOf = new Map(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const gross = new Map<string, Map<number, number>>();
  for (const s of (sc ?? []) as { round_player_id: string; hole: number; gross: number }[]) {
    if (!gross.has(s.round_player_id)) gross.set(s.round_player_id, new Map());
    gross.get(s.round_player_id)!.set(s.hole, s.gross);
  }
  const t = teeRow as unknown as { name: string; rating: number | string; slope: number; courses: { name: string } | null } | null;
  const ex = extra.data as { practice?: boolean; weather?: PlayedWeather | null } | null;
  const players = await Promise.all(list.map(async (x) => {
    const me = x.player_id === playerId;
    const st = me ? await statsOf(admin, x.id) : null;
    return {
      name: x.player_id ? (nameOf.get(x.player_id) ?? 'Player') : (x.guest_name ?? 'Guest'), me, courseHandicap: x.course_handicap,
      gross: holes.map((h) => gross.get(x.id)?.get(h.number) ?? null),
      stats: st ? holes.map((h) => st.get(h.number) ?? null) : undefined,
    };
  }));
  return {
    date: r.play_date, course: t?.courses?.name ?? 'Course', tee: t?.name ?? '', rating: t ? Number(t.rating) : null, slope: t?.slope ?? null,
    kind: ex?.practice ? 'Practice round' : 'Everyday round', weather: weatherText(ex?.weather),
    holes: holes.map((h) => ({ number: h.number, par: h.par, strokeIndex: h.strokeIndex, yards: yards.get(h.number) ?? null })),
    players: players.sort((a, b) => Number(b.me) - Number(a.me)),
  };
}

/** Every finished round of mine (tour and everyday, practice too), newest first, with my hole stats where kept. */
export async function exportMyRounds(admin: Admin, playerId: string, name: string): Promise<ExportRound[]> {
  const rounds = await playerStatRounds(admin, playerId);
  return rounds
    .sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0))
    .map((r) => ({
      date: r.date, course: r.name ?? r.label, tee: r.tee?.name ?? '', rating: r.tee?.rating ?? null, slope: r.tee?.slope ?? null,
      kind: !r.everyday ? 'Tour event' : r.practice ? 'Practice round' : 'Everyday round', weather: null,
      holes: r.holes.map((h) => ({ number: h.number, par: h.par, strokeIndex: h.strokeIndex, yards: null })),
      players: [{ name, me: true, courseHandicap: null, gross: r.gross, stats: r.stats }],
    }));
}

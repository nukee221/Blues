import 'server-only';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeeInfo } from '@/lib/courses';
import { courseGeoForTee } from '@/lib/courseGeo';
import { roundHoles } from '@/lib/casualRound';
import { saveCasualRoundWeather, weatherNowAtTee } from '@/lib/weatherServer';
import type { PlayedWeather } from '@/lib/weather';
import { bagOf } from '@/lib/bag';
import { STAT_COLS, STAT_COLS_77, STAT_COLS_88, statsFromRow, type HoleStats, type StatRow } from '@/lib/golfStats';
import type { StablefordSettings } from '@/lib/games/stableford';
import type { SkinsSettings } from '@/lib/games/skins';
import type { NassauSettings } from '@/lib/games/nassau';
import type { BestBallSettings } from '@/lib/games/bestBall';
import type { ScrambleScores, ScrambleSettings } from '@/lib/games/scramble';
import type { WolfSettings } from '@/lib/games/wolf';
import type { VegasSettings } from '@/lib/games/vegas';
import type { ShambleSettings } from '@/lib/games/shamble';

type Admin = SupabaseClient;

/** The round if the signed-in player is in it (any tour player in a round can keep its score). */
export async function roundForMe(admin: Admin, roundId: string, playerId: string) {
  if (!z.string().uuid().safeParse(roundId).success) return null;
  const { data: r } = await admin.from('casual_rounds').select('id, created_by, tee_id, play_date, holes, start_hole, finished_at').eq('id', roundId).maybeSingle();
  if (!r) return null;
  const { data: me } = await admin.from('casual_round_players').select('id').eq('round_id', roundId).eq('player_id', playerId).maybeSingle();
  return me ? (r as { id: string; created_by: string; tee_id: string; play_date: string; holes: 9 | 18; start_hole: 1 | 10; finished_at: string | null }) : null;
}


export type CasualPlayer = { id: string; playerId: string | null; name: string; courseHandicap: number | null; teeId?: string | null; teeName?: string | null; venmo?: string | null; cashapp?: string | null };

/** Everything the everyday-round card shows (service role; call after roundForMe). */
export async function casualRoundView(admin: Admin, r: NonNullable<Awaited<ReturnType<typeof roundForMe>>>, playerId?: string) {
  const [tee, { data: teeRow }, { data: rps }, gps] = await Promise.all([
    getTeeInfo(r.tee_id, admin),
    admin.from('tees').select('name, courses(name)').eq('id', r.tee_id).maybeSingle(),
    admin.from('casual_round_players').select('id, player_id, guest_name, course_handicap, position, tee_id').eq('round_id', r.id).order('position')
      .then((res) => (res.error ? admin.from('casual_round_players').select('id, player_id, guest_name, course_handicap, position').eq('round_id', r.id).order('position') : res)), // tee_id: 0090
    courseGeoForTee(admin, r.tee_id),
  ]);
  const list = (rps ?? []) as { id: string; player_id: string | null; guest_name: string | null; course_handicap: number | null; tee_id?: string | null }[];
  const ids = list.map((x) => x.player_id).filter((x): x is string => !!x);
  // Venmo / Cash App names for Settle up (0091); none before that update is on the database.
  const withPay = ids.length ? await admin.from('players').select('id, name, venmo, cashapp').in('id', ids) : { data: [], error: null };
  const ppl = withPay.error ? (await admin.from('players').select('id, name').in('id', ids)).data : withPay.data;
  const pplRows = (ppl ?? []) as { id: string; name: string; venmo?: string | null; cashapp?: string | null }[];
  const nameOf = new Map(pplRows.map((p) => [p.id, p.name]));
  const payOf = new Map(pplRows.map((p) => [p.id, { venmo: p.venmo ?? null, cashapp: p.cashapp ?? null }]));
  const holes = roundHoles(tee.holes, r.holes, r.start_hole);
  const { data: sc } = list.length ? await admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', list.map((x) => x.id)) : { data: [] };
  const scores: Record<string, (number | null)[]> = Object.fromEntries(list.map((x) => [x.id, holes.map(() => null)]));
  for (const s of (sc ?? []) as { round_player_id: string; hole: number; gross: number }[]) {
    const i = holes.findIndex((h) => h.number === s.hole);
    if (i >= 0 && scores[s.round_player_id]) scores[s.round_player_id]![i] = s.gross;
  }
  // Games (0068); none before that update is on the database.
  const { data: gm, error: gmErr } = await admin.from('casual_round_games').select('id, kind, settings, stake_cents').eq('round_id', r.id);
  const games = (gmErr ? [] : (gm ?? [])) as { id: string; kind: string; settings: unknown; stake_cents: number }[];
  const sf = games.find((g) => g.kind === 'stableford');
  const sk = games.find((g) => g.kind === 'skins');
  const na = games.find((g) => g.kind === 'nassau');
  const bb = games.find((g) => g.kind === 'best_ball');
  const scr = games.find((g) => g.kind === 'scramble');
  const wf = games.find((g) => g.kind === 'wolf');
  const vg = games.find((g) => g.kind === 'vegas');
  const sh = games.find((g) => g.kind === 'shamble');
  const scrScores: ScrambleScores = {};
  if (scr) {
    const n = (scr.settings as ScrambleSettings).teams.length;
    for (let t = 0; t < n; t++) scrScores[t] = { score: holes.map(() => null), drive: holes.map(() => null) };
    const { data: ss } = await admin.from('casual_game_scores').select('team, hole, score, drive').eq('game_id', scr.id);
    for (const x of (ss ?? []) as { team: number; hole: number; score: number; drive: string | null }[]) {
      const i = holes.findIndex((h) => h.number === x.hole);
      if (i >= 0 && scrScores[x.team]) { scrScores[x.team]!.score[i] = x.score; scrScores[x.team]!.drive[i] = x.drive; }
    }
  }
  const t = teeRow as unknown as { name: string; courses: { name: string } | null } | null;
  // My own hole stats (0063); empty before that update is on the database.
  const myRow = playerId ? list.find((x) => x.player_id === playerId)?.id ?? null : null;
  const myStats: (HoleStats | null)[] = holes.map(() => null);
  if (myRow) {
    let { data: st, error: stErr } = await admin.from('casual_scores').select(`hole, ${STAT_COLS_88}`).eq('round_player_id', myRow);
    if (stErr) ({ data: st, error: stErr } = await admin.from('casual_scores').select(`hole, ${STAT_COLS_77}`).eq('round_player_id', myRow)); // before 0088
    if (stErr) ({ data: st, error: stErr } = await admin.from('casual_scores').select(`hole, ${STAT_COLS}`).eq('round_player_id', myRow)); // before 0077
    if (!stErr) for (const x of (st ?? []) as unknown as (StatRow & { hole: number })[]) {
      const i = holes.findIndex((h) => h.number === x.hole);
      if (i >= 0) myStats[i] = statsFromRow(x);
    }
  }
  // Practice round and my Simple / Full choice (0077); off and full before that update is on the database.
  const { data: pr } = await admin.from('casual_rounds').select('practice').eq('id', r.id).maybeSingle();
  const { data: se } = playerId ? await admin.from('players').select('score_entry').eq('id', playerId).maybeSingle() : { data: null };
  // My bag (0088), for the club off the tee; a typical bag before that update or until set.
  const { data: bg, error: bgErr } = playerId ? await admin.from('players').select('bag').eq('id', playerId).maybeSingle() : { data: null, error: null };
  const bag = bagOf(bgErr ? null : (bg as { bag?: unknown } | null)?.bag);
  const bagSet = !bgErr && Array.isArray((bg as { bag?: unknown } | null)?.bag);
  const practice = !!(pr as { practice?: boolean } | null)?.practice;
  const scoreEntry: 'simple' | 'full' = (se as { score_entry?: string } | null)?.score_entry === 'simple' ? 'simple' : 'full';
  // Weather (0062): now while playing; once finished, what it was played in (saved now if it was missed).
  let played: PlayedWeather | null = null;
  if (r.finished_at) {
    const { data: w, error: wErr } = await admin.from('casual_rounds').select('weather, created_at').eq('id', r.id).maybeSingle();
    const ww = w as { weather: PlayedWeather | null; created_at: string } | null;
    if (!wErr && ww) played = ww.weather ?? (await saveCasualRoundWeather(admin, { id: r.id, tee_id: r.tee_id, created_at: ww.created_at, finished_at: r.finished_at, play_date: r.play_date }));
  }
  // Editing the group (0090): the course's tees, and tour players I can add (a tour player adds tour players; anyone adds guests).
  const { data: courseRow } = await admin.from('tees').select('course_id').eq('id', r.tee_id).maybeSingle();
  const { data: courseTees } = courseRow ? await admin.from('tees').select('id, name, rating, slope, par, holes(number)').eq('course_id', (courseRow as { course_id: string }).course_id).order('name') : { data: [] };
  const me = playerId ? (await admin.from('players').select('on_tour').eq('id', playerId).maybeSingle()).data as { on_tour: boolean } | null : null;
  const { data: tourPeople } = me?.on_tour ? await admin.from('players').select('id, name').eq('on_tour', true).order('name') : { data: [] };
  const inRound = new Set(ids);
  const edit = {
    tees: ((courseTees ?? []) as { id: string; name: string; rating: number | string; slope: number; par: number; holes: unknown[] }[])
      .filter((t) => t.holes.length >= (r.holes === 9 ? 9 : 18) || t.id === r.tee_id)
      .map((t) => ({ id: t.id, name: t.name, rating: Number(t.rating), slope: t.slope })),
    people: ((tourPeople ?? []) as { id: string; name: string }[]).filter((p) => !inRound.has(p.id)),
    perPlayerTees: !list.length || 'tee_id' in list[0]!,
  };

  // Hole timer + Nudge (0089): the clock, the pace target, the last nudge, and when each hole was finished (its last score).
  let clock: RoundClockView | null = null;
  const { data: ck, error: ckErr } = await admin.from('casual_rounds').select('clock_started_at, pace_minutes, nudged_at, nudged_by').eq('id', r.id).maybeSingle();
  if (!ckErr && ck) {
    const c = ck as { clock_started_at: string | null; pace_minutes: number; nudged_at: string | null; nudged_by: string | null };
    const doneAt: Record<number, string> = {};
    const { data: ts } = list.length ? await admin.from('casual_scores').select('round_player_id, hole, client_ts, created_at').in('round_player_id', list.map((x) => x.id)) : { data: [] };
    const times = (ts ?? []) as { round_player_id: string; hole: number; client_ts: string | null; created_at: string }[];
    for (const h of holes) {
      const at = times.filter((x) => x.hole === h.number);
      if (at.length < list.length) continue;
      doneAt[h.number] = at.map((x) => x.client_ts ?? x.created_at).sort().at(-1)!;
    }
    const by = c.nudged_by ? (nameOf.get(c.nudged_by) ?? (await admin.from('players').select('name').eq('id', c.nudged_by).maybeSingle()).data?.name ?? 'Someone') : null;
    clock = { startedAt: c.clock_started_at, paceMinutes: c.pace_minutes, nudgedAt: c.nudged_at, nudgedBy: by, nudgedByMe: !!playerId && c.nudged_by === playerId, doneAt };
  }
  return {
    id: r.id,
    playDate: r.play_date,
    clock,
    finished: !!r.finished_at,
    createdBy: r.created_by,
    courseName: t?.courses?.name ?? 'Course',
    teeName: t?.name ?? '',
    holes,
    players: list.map((x): CasualPlayer => ({ id: x.id, playerId: x.player_id, name: x.player_id ? (nameOf.get(x.player_id) ?? 'Player') : (x.guest_name ?? 'Guest'), courseHandicap: x.course_handicap, teeId: x.tee_id ?? null, teeName: x.tee_id ? (edit.tees.find((t) => t.id === x.tee_id)?.name ?? null) : null, ...(x.player_id ? payOf.get(x.player_id) : {}) })),
    teeId: r.tee_id,
    edit,
    scores,
    gps,
    weather: r.finished_at ? null : await weatherNowAtTee(admin, r.tee_id),
    played,
    myRow,
    myStats,
    practice,
    scoreEntry,
    bag,
    bagSet,
    gamesReady: !gmErr,
    stableford: sf ? { settings: sf.settings as StablefordSettings, stakeCents: sf.stake_cents } : null,
    skins: sk ? { settings: sk.settings as SkinsSettings, stakeCents: sk.stake_cents } : null,
    nassau: na ? { settings: na.settings as NassauSettings, stakeCents: na.stake_cents } : null,
    bestBall: bb ? { settings: bb.settings as BestBallSettings, stakeCents: bb.stake_cents } : null,
    wolf: wf ? { settings: wf.settings as WolfSettings, stakeCents: wf.stake_cents } : null,
    shamble: sh ? { settings: sh.settings as ShambleSettings, stakeCents: sh.stake_cents } : null,
    vegas: vg ? { settings: vg.settings as VegasSettings, stakeCents: vg.stake_cents } : null,
    scramble: scr ? { settings: scr.settings as ScrambleSettings, stakeCents: scr.stake_cents, scores: scrScores } : null,
  };
}
export type CasualRoundView = Awaited<ReturnType<typeof casualRoundView>>;

/** Hole timer + Nudge (0089); null before that update is on the database. */
export type RoundClockView = { startedAt: string | null; paceMinutes: number; nudgedAt: string | null; nudgedBy: string | null; nudgedByMe: boolean; doneAt: Record<number, string> };

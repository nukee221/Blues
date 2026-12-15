'use server';
import { requireRevisionsOnStaging } from '@/lib/appEnv';
import { cleanCashApp, cleanVenmo } from '@/lib/settleUp';
import { z } from 'zod';
import { after } from 'next/server';
import { getPusher } from '@/lib/push';
import { afterReply } from '@/lib/notify';
import { notifyRoundFinished } from '@/lib/notifyMoments';
import { forecastFor, HUNTSVILLE, saveCasualRoundWeather } from '@/lib/weatherServer';
import { FORECAST_DAYS, forecastText } from '@/lib/weather';
import { centralInputToIso, TOUR_TZ } from '@/lib/time';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getTeeInfo } from '@/lib/courses';
import { casualCourseHandicap, roundHoles } from '@/lib/casualRound';
import { casualRoundView, roundForMe, type CasualRoundView } from '@/lib/casualRoundServer';
import { statsToRow, type HoleStats } from '@/lib/golfStats';
import { decideScore, playerWriter, type StoredScore } from '@/lib/scoreRevision';
import { CLUBS, MAX_CLUBS, NEW_92, bagOf, cleanYards, isClub } from '@/lib/bag';

const startSchema = z.object({
  teeId: z.string().uuid(),
  playDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  holes: z.union([z.literal(9), z.literal(18)]),
  startHole: z.union([z.literal(1), z.literal(10)]),
  playerIds: z.array(z.string().uuid()).max(4),
  guests: z.array(z.string().trim().min(1).max(60)).max(4),
  practice: z.boolean().optional(),
});

/** Start an everyday round: me plus up to 4 tour players or guests (5 makes a wolf game). Course handicaps are locked in now. */
export async function startRound(input: z.input<typeof startSchema>): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const p = startSchema.parse(input);
    const others = [...new Set(p.playerIds.filter((id) => id !== player.id))];
    if (others.length + p.guests.length > 4) throw new ActionError(ACT.invalid, 'Up to 5 players in a round');
    const admin = createAdminClient();
    const tee = await getTeeInfo(p.teeId, admin);
    // Tour players pick other tour players; someone signed up on their own adds friends as guests (for now).
    if (others.length && !player.on_tour) throw new ActionError(ACT.notOnTour, 'Add your friends by name');
    const { data: people } = await admin.from('players').select('id, handicap_index, on_tour').in('id', [player.id, ...others]);
    const rowsFound = (people ?? []) as { id: string; handicap_index: number | string | null; on_tour: boolean }[];
    const idx = new Map(rowsFound.map((x) => [x.id, x.handicap_index === null ? null : Number(x.handicap_index)]));
    if (others.some((id) => !rowsFound.some((x) => x.id === id && x.on_tour))) throw new ActionError(ACT.notFound, 'Player not found');
    const count = tee.holes.length <= 9 ? 9 : p.holes;
    const row: Record<string, unknown> = { created_by: player.id, tee_id: p.teeId, play_date: p.playDate, holes: count, start_hole: count === 9 ? p.startHole : 1 };
    if (p.practice) row.practice = true;
    const { data: r, error } = await admin.from('casual_rounds').insert(row).select('id').single();
    if (error || !r) throw new Error(error?.message ?? 'Could not start the round');
    const rows = [
      ...[player.id, ...others].map((id) => ({ player_id: id, guest_name: null, course_handicap: casualCourseHandicap(idx.get(id) ?? null, tee, count) })),
      ...p.guests.map((g) => ({ player_id: null, guest_name: g, course_handicap: null })),
    ].map((x, i) => ({ ...x, round_id: r.id, position: i }));
    const { error: e2 } = await admin.from('casual_round_players').insert(rows);
    if (e2) throw new Error(e2.message);
    return { id: r.id };
  });
}

const miss = z.enum(['hit', 'left', 'right', 'short', 'long']);
const statsSchema = z.object({
  putts: z.number().int().min(0).max(10).nullable(),
  fairway: miss.nullable(),
  penalties: z.number().int().min(0).max(10).nullable(),
  sand: z.boolean().nullable(),
  upDown: z.boolean().nullable(),
  // 0077 (older phones' queued scores don't have these).
  green: miss.nullable().default(null),
  penaltyTypes: z.array(z.enum(['ob', 'water', 'unplayable', 'lost', 'other'])).max(10).nullable().default(null),
  fairwayBunker: z.boolean().nullable().default(null),
  firstPutt: z.number().int().min(0).max(300).nullable().default(null),
  madePutt: z.number().int().min(0).max(300).nullable().default(null),
  teeClub: z.string().refine(isClub).nullable().default(null), // 0088
});
/** `stats` (0063) only from the player's own phone; without it the hole's stats are left as they are. */
const entry = z.object({ playerId: z.string().uuid(), hole: z.number().int().min(1).max(18), gross: z.number().int().min(1).max(20), clientTs: z.string(), stats: statsSchema.optional(), baseRevision: z.number().int().min(0).optional() });

/**
 * The card's latest copy, for its 30-second check on the other phones' scores. A server action, not router.refresh():
 * a refresh that fails with no signal makes Next load the whole page, and Android showed its offline dinosaur and lost
 * what was being typed (Terry, Dec 2026). A failed action is only a failed call.
 */
export async function roundLatest(roundId: string): Promise<ActionResult<CasualRoundView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    return casualRoundView(admin, r, player.id);
  });
}

type RoundScore = { playerId: string; hole: number; gross: number; revision: number };
type RoundSaveResult = {
  accepted: number;
  rejected: { playerId: string; hole: number; reason: string }[];
  /** 0097: scores now stored, with their revision; and scores another phone set that the server kept instead. */
  applied?: RoundScore[];
  superseded?: (RoundScore & { by: 'other' })[];
};

/**
 * Score queue send: `playerId` is the round player's row. 0097: the server decides by revision (lib/scoreRevision.ts),
 * never by comparing phones' clocks. A player's own stats go only on their own row and are written separately from
 * the score, so another phone's score and a stats edit never undo each other.
 */
export async function saveRoundScores(roundId: string, entries: unknown[], device?: unknown): Promise<ActionResult<RoundSaveResult>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished');
    if (!Array.isArray(entries) || entries.length > 200) throw new ActionError(ACT.invalid, 'Too many scores');
    const { data: rps, error: rpsErr } = await admin.from('casual_round_players').select('id, player_id').eq('round_id', roundId);
    // Reviewer finding 4 (2026-12-16): a failed lookup is not an empty round. Fail, and the phone's queue retries.
    if (rpsErr) throw new Error('Could not read the round; retrying');
    const rpList = (rps ?? []) as { id: string; player_id: string | null }[];
    const members = new Set(rpList.map((x) => x.id));
    const myRow = rpList.find((x) => x.player_id === player.id)?.id;
    const played = new Set(roundHoles((await getTeeInfo(r.tee_id, admin)).holes, r.holes, r.start_hole).map((h) => h.number));
    const rejected: { playerId: string; hole: number; reason: string }[] = [];
    type Row = { round_player_id: string; hole: number; gross: number; client_ts: string; t: number; base?: number; stats?: z.infer<typeof statsSchema> };
    const newest = new Map<string, Row>();
    const now = Date.now();
    for (const raw of entries) {
      const e = entry.safeParse(raw);
      const x = raw as { playerId?: string; hole?: number };
      if (!e.success || !members.has(e.data.playerId) || !played.has(e.data.hole)) {
        rejected.push({ playerId: String(x?.playerId ?? ''), hole: Number(x?.hole ?? 0), reason: 'invalid' });
        continue;
      }
      const t = Math.min(now, Date.parse(e.data.clientTs) || now);
      const k = `${e.data.playerId}:${e.data.hole}`;
      const prev = newest.get(k);
      if (!prev || prev.t <= t) newest.set(k, { round_player_id: e.data.playerId, hole: e.data.hole, gross: e.data.gross, client_ts: new Date(t).toISOString(), t, base: e.data.baseRevision, stats: e.data.stats });
    }
    const rows = [...newest.values()];
    if (!rows.length) return { accepted: 0, rejected, applied: [], superseded: [] };

    // Stats only for the signed-in player's own row (columns by which database update is on: 0088, 0077, 0063).
    const statsFor = (x: Row) => (x.stats && x.round_player_id === myRow ? (level: 88 | 77 | 63) => statsToRow(x.stats as HoleStats, level) : null);
    async function withStats<T extends { error: { message: string } | null }>(x: Row, write: (cols: Record<string, unknown>) => PromiseLike<T>): Promise<T> {
      const st = statsFor(x);
      if (!st) return write({});
      let res = await write(st(88));
      if (res.error && /tee_club/.test(res.error.message)) res = await write(st(77));
      if (res.error && /green|penalty_types|fairway_bunker|first_putt|made_putt/.test(res.error.message)) res = await write(st(63));
      return res;
    }

    const { data: cur, error: curErr } = await admin.from('casual_scores')
      .select('round_player_id, hole, gross, client_ts, revision, writer').in('round_player_id', [...members]);
    if (curErr) {
      // Before 0097 is on the database: the old rule (each upload replaces the hole), so scoring never stops.
      if (!/revision|writer/.test(curErr.message)) throw new Error(curErr.message);
      requireRevisionsOnStaging();
      for (const x of rows) {
        const { error } = await withStats(x, (cols) => admin.from('casual_scores')
          .upsert({ round_player_id: x.round_player_id, hole: x.hole, gross: x.gross, client_ts: x.client_ts, ...cols }, { onConflict: 'round_player_id,hole' }));
        if (error) throw new Error(error.message);
      }
      return { accepted: rows.length, rejected };
    }
    const stored = new Map(((cur ?? []) as (StoredScore & { round_player_id: string; hole: number })[]).map((x) => [`${x.round_player_id}:${x.hole}`, x]));
    const writer = playerWriter(player.id, device);
    const conflict = () => new Error('Scores changed while saving; retrying'); // the queue keeps the batch and retries
    const applied: RoundScore[] = [];
    const superseded: (RoundScore & { by: 'other' })[] = [];
    let accepted = 0;
    for (const x of rows) {
      const k = `${x.round_player_id}:${x.hole}`;
      const row = stored.get(k) ?? null;
      const decision = decideScore(row, { gross: x.gross, t: x.t, base: x.base }, writer);
      const key = { playerId: x.round_player_id, hole: x.hole };
      if (decision === 'insert') {
        const { data, error } = await withStats(x, (cols) => admin.from('casual_scores')
          .insert({ round_player_id: x.round_player_id, hole: x.hole, gross: x.gross, client_ts: x.client_ts, writer, revision: 1, ...cols }).select('revision'));
        if (error) throw (error as { code?: string }).code === '23505' ? conflict() : new Error(error.message);
        applied.push({ ...key, gross: x.gross, revision: ((data ?? []) as { revision: number }[])[0]?.revision ?? 1 });
        accepted++;
      } else if (decision === 'update') {
        const { data, error } = await withStats(x, (cols) => admin.from('casual_scores')
          .update({ gross: x.gross, client_ts: x.client_ts, writer, revision: row!.revision + 1, ...cols })
          .eq('round_player_id', x.round_player_id).eq('hole', x.hole).eq('revision', row!.revision).select('revision'));
        if (error) throw new Error(error.message);
        const done = (data ?? []) as { revision: number }[];
        if (!done.length) throw conflict();
        applied.push({ ...key, gross: x.gross, revision: done[0]!.revision });
        accepted++;
      } else {
        // The stored score stands; my own stats for the hole are still saved (they are mine alone).
        if (statsFor(x)) {
          const { error } = await withStats(x, (cols) => admin.from('casual_scores').update(cols).eq('round_player_id', x.round_player_id).eq('hole', x.hole));
          if (error) throw new Error(error.message);
        }
        const now = { ...key, gross: row!.gross, revision: row!.revision };
        if (decision === 'same' && row!.gross === x.gross) applied.push(now);
        else superseded.push({ ...now, by: 'other' });
      }
    }
    return { accepted, rejected, applied, superseded };
  });
}

/** Finish (locks the card) or reopen it. */
export async function finishRound(roundId: string, finished = true): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    if (!(await roundForMe(admin, roundId, player.id))) throw new ActionError(ACT.notFound, 'Round not found');
    const { data: before } = await admin.from('casual_rounds').select('finished_at').eq('id', roundId).maybeSingle();
    const wasFinished = !!before?.finished_at;
    const finishedAt = finished ? new Date().toISOString() : null;
    const { data: row, error } = await admin.from('casual_rounds').update({ finished_at: finishedAt }).eq('id', roundId).select('id, tee_id, created_at, finished_at, play_date').single();
    if (error) throw new Error(error.message);
    // Save the weather it was played in (Batch 6 step 5) after replying, so finishing stays quick.
    if (finished && row) after(() => saveCasualRoundWeather(createAdminClient(), row as { id: string; tee_id: string; created_at: string; finished_at: string | null; play_date: string }));
    // Followers hear about it (store apps, 2026-12-14). Only the first time it's marked finished.
    if (finished && row && !wasFinished) afterReply(() => notifyRoundFinished(createAdminClient(), getPusher(), roundId));
    return null;
  });
}

/** The player who started it can delete the round. */
export async function deleteRound(roundId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r || r.created_by !== player.id) throw new ActionError(ACT.notFound, 'Only the player who started it can delete it');
    const { error } = await admin.from('casual_rounds').delete().eq('id', roundId);
    if (error) throw new Error(error.message);
    return null;
  });
}

/**
 * Forecast for starting a round (Batch 6 step 5): from now for 4½ hours today, 8 am–1 pm on a later day within the
 * forecast's reach (7 days); null otherwise or if the weather services are down.
 */
export async function courseForecast(courseId: string, playDate: string): Promise<{ text: string; exact: boolean } | null> {
  await requireUser();
  if (!z.string().uuid().safeParse(courseId).success || !/^\d{4}-\d{2}-\d{2}$/.test(playDate)) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());
  const ahead = Math.round((Date.parse(`${playDate}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
  if (ahead < 0 || ahead >= FORECAST_DAYS) return null;
  const { data } = await createAdminClient().from('courses').select('lat, lon').eq('id', courseId).maybeSingle();
  const c = data as { lat: number | null; lon: number | null } | null;
  const loc = c?.lat != null && c?.lon != null ? { lat: c.lat, lon: c.lon } : HUNTSVILLE;
  const from = ahead === 0 ? new Date().toISOString() : centralInputToIso(`${playDate}T08:00`);
  const f = await forecastFor(loc, from, ahead === 0 ? 4.5 : 5).catch(() => null);
  return f ? { text: forecastText(f), exact: loc !== HUNTSVILLE } : null;
}

/** Practice round (0077): counts for stats only, not the handicap, trophies or the feed. Anyone in the round can change it. */
export async function setPractice(roundId: string, practice: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    if (!(await roundForMe(admin, roundId, player.id))) throw new ActionError(ACT.notFound, 'Round not found');
    const { error } = await admin.from('casual_rounds').update({ practice: z.boolean().parse(practice) }).eq('id', roundId);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** How much I tap on the card (0077): simple (score and putts) or full (every stat). Saved for me. */
export async function setScoreEntry(mode: 'simple' | 'full'): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { error } = await createAdminClient().from('players').update({ score_entry: z.enum(['simple', 'full']).parse(mode) }).eq('id', player.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** My bag (0088): the clubs I carry, at most 14. */
/** Save my bag and, with `yards`, how far I hit each club (0094; blank = let the app guess). */
export async function saveBag(clubs: string[], yards?: Record<string, number | null>): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const list = z.array(z.string().refine(isClub)).max(CLUBS.length).parse(clubs);
    const bag = bagOf(list);
    if (!list.length) throw new ActionError(ACT.invalid, 'Pick at least one club');
    if (bag.length > MAX_CLUBS) throw new ActionError(ACT.invalid, `The rules allow ${MAX_CLUBS} clubs; you picked ${bag.length}`);
    const { error } = await createAdminClient().from('players').update({ bag }).eq('id', player.id);
    if (error && /bag/.test(error.message) && bag.some((k) => (NEW_92 as readonly string[]).includes(k))) throw new Error('Mini driver, 4 wood, 7 hybrid and chipper aren’t switched on yet (database update 0092)');
    if (error) throw new Error(/bag/.test(error.message) ? 'My bag isn’t switched on yet (database update 0088)' : error.message);
    if (yards !== undefined) {
      const clean = cleanYards(z.record(z.string(), z.number().nullable()).parse(yards), bag);
      const y = await createAdminClient().from('players').update({ club_yards: Object.keys(clean).length ? clean : null }).eq('id', player.id);
      if (y.error) throw new Error(/club_yards/.test(y.error.message) ? 'Bag saved. Club distances aren’t switched on yet (database update 0094)' : y.error.message);
    }
    return null;
  });
}

/** Settle up (0091): my Venmo username and Cash App $cashtag, so the people who owe me can pay with one tap. */
export async function savePayHandles(venmo: string, cashapp: string): Promise<ActionResult<{ venmo: string | null; cashapp: string | null }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const v = venmo.trim() ? cleanVenmo(venmo) : null;
    const c = cashapp.trim() ? cleanCashApp(cashapp) : null;
    if (venmo.trim() && !v) throw new ActionError(ACT.invalid, 'That doesn’t look like a Venmo username (5–30 letters, numbers, - or _)');
    if (cashapp.trim() && !c) throw new ActionError(ACT.invalid, 'That doesn’t look like a Cash App $cashtag');
    const { error } = await createAdminClient().from('players').update({ venmo: v, cashapp: c }).eq('id', player.id);
    if (error) throw new Error(/venmo|cashapp/.test(error.message) ? 'Pay buttons aren’t switched on yet (database update 0091)' : error.message);
    return { venmo: v, cashapp: c };
  });
}

/** Hole timer (0089): the group tees off now, with a target for 18 holes. Anyone in the round. */
export async function startClock(roundId: string, paceMinutes: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const pace = z.number().int().min(120).max(420).parse(paceMinutes);
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished');
    const { error } = await admin.from('casual_rounds').update({ clock_started_at: new Date().toISOString(), pace_minutes: pace }).eq('id', roundId);
    if (error) throw new Error(/clock_started_at|pace_minutes/.test(error.message) ? 'The hole timer isn’t switched on yet (database update 0089)' : error.message);
    return null;
  });
}

/** Nudge (0089): tell the group to pick up the pace; every phone in the round shows it. At most once a minute. */
export async function nudgeGroup(roundId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished');
    const { data: last } = await admin.from('casual_rounds').select('nudged_at').eq('id', roundId).maybeSingle();
    const at = (last as { nudged_at: string | null } | null)?.nudged_at;
    if (at && Date.now() - Date.parse(at) < 60_000) throw new ActionError(ACT.invalid, 'The group was nudged a moment ago');
    const { error } = await admin.from('casual_rounds').update({ nudged_at: new Date().toISOString(), nudged_by: player.id }).eq('id', roundId);
    if (error) throw new Error(/nudged/.test(error.message) ? 'Nudge isn’t switched on yet (database update 0089)' : error.message);
    return null;
  });
}

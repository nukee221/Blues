'use server';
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
import { storedRound } from '@/lib/leftEarlyServer';
import { byPlayer } from '@/lib/roundCompletion';
import { STAT_KEYS, type StatKey } from '@/lib/golfStats';
import { casualScoreWriter, type ScoreWrite, type WriteResult } from '@/lib/casualScoreWrites';
import type { RejectedScore } from '@/lib/scoreQueue';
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
    const row: Record<string, unknown> = { created_by: player.id, tee_id: p.teeId, play_date: p.playDate, holes: count, start_hole: tee.holes.length > 9 ? p.startHole : 1 };
    if (p.practice) row.practice = true;
    const { data: r, error } = await admin.from('casual_rounds').insert(row).select('id').single();
    if (error || !r) throw new Error(error?.message ?? 'Could not start the round');
    const rows = [
      ...[player.id, ...others].map((id) => ({ player_id: id, guest_name: null, course_handicap: casualCourseHandicap(idx.get(id) ?? null, { ...tee, holeCount: tee.holes.length }, count) })),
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
/**
 * `stats` (0063) only from the player's own phone; without it the hole's stats are left as they are.
 * HQ #38 (older pages don't send these): `fields`, the stats that were changed (without it, all of them);
 * `statsOnly`, the score was not edited; `statsTs`, when the stats were edited, if later than the score.
 */
const entry = z.object({
  playerId: z.string().uuid(), hole: z.number().int().min(1).max(18), gross: z.number().int().min(1).max(20), clientTs: z.string(), stats: statsSchema.optional(),
  fields: z.array(z.enum(STAT_KEYS as [StatKey, ...StatKey[]])).max(STAT_KEYS.length).optional(), statsOnly: z.boolean().optional(), statsTs: z.string().optional(),
});
/** An edit's time further ahead of the server's than this counts as now. */
const CLOCK_AHEAD_MS = 5_000;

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

/**
 * The server's time, asked before a phone sends an edit. The phone works out each edit's time from it once
 * (HQ #48, lib/everydaySave). Saves nothing.
 */
export async function serverClock(roundId: string): Promise<ActionResult<{ clock: number }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const r = await roundForMe(createAdminClient(), roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished');
    return { clock: Date.now() };
  });
}

/**
 * Saves edits from a phone; `playerId` is the round player's row. The newest edit of a hole stands, whatever order
 * edits arrive in (HQ #38, lib/casualScoreWrites). An edit that lost to a newer one comes back in `rejected` as
 * `stale` with the score that is there, so the phone can show it: it is never dropped silently.
 * Keep its two inputs: cards left open through a release still call it that way (test/openCardActions).
 */
export async function saveRoundScores(roundId: string, entries: unknown[]): Promise<ActionResult<{ accepted: number; rejected: RejectedScore[] }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished');
    if (!Array.isArray(entries) || entries.length > 200) throw new ActionError(ACT.invalid, 'Too many scores');
    const now = Date.now();
    const { data: rps } = await admin.from('casual_round_players').select('id, player_id').eq('round_id', roundId);
    const members = (rps ?? []) as { id: string; player_id: string | null }[];
    const myRow = members.find((x) => x.player_id === player.id)?.id;
    const played = new Set(roundHoles((await getTeeInfo(r.tee_id, admin)).holes, r.holes, r.start_hole).map((h) => h.number));
    const rejected: RejectedScore[] = [];
    // A time slightly ahead is kept as it is, so sending the same edit again is the same edit; far ahead counts as now.
    const time = (iso: string | undefined) => { const t = Date.parse(iso ?? '') || now; return t > now + CLOCK_AHEAD_MS ? now : t; };
    type Edit = z.infer<typeof entry> & { t: number };
    const newest = new Map<string, Edit>();
    for (const raw of entries) {
      const e = entry.safeParse(raw);
      const x = raw as { playerId?: string; hole?: number };
      // Stats only for the signed-in player's own row; a score from another phone keeps the stats already saved.
      if (!e.success || !members.some((m) => m.id === e.data.playerId) || !played.has(e.data.hole) || (e.data.statsOnly && (!e.data.stats || e.data.playerId !== myRow))) {
        rejected.push({ playerId: String(x?.playerId ?? ''), hole: Number(x?.hole ?? 0), reason: 'invalid' });
        continue;
      }
      const t = time(e.data.clientTs);
      const k = `${e.data.playerId}:${e.data.hole}`;
      const prev = newest.get(k);
      if (!prev || prev.t <= t) newest.set(k, { ...e.data, t });
    }
    // One write per edit; a score and stats edited at different times are two, oldest first.
    const first: ScoreWrite[] = [];
    const second: (ScoreWrite | null)[] = [];
    const edits = [...newest.values()];
    for (const e of edits) {
      const mine = e.playerId === myRow && !!e.stats;
      const base = { row: e.playerId, hole: e.hole, shownGross: e.gross };
      const withStats = mine ? { stats: e.stats, fields: e.fields } : {};
      const st = mine && e.statsTs ? Math.max(e.t, time(e.statsTs)) : e.t;
      if (e.statsOnly) { first.push({ ...base, at: st, gross: null, ...withStats }); second.push(null); }
      else if (st > e.t) { first.push({ ...base, at: e.t, gross: e.gross }); second.push({ ...base, at: st, gross: null, ...withStats }); }
      else { first.push({ ...base, at: e.t, gross: e.gross, ...withStats }); second.push(null); }
    }
    const write = casualScoreWriter(admin);
    const one = await write(first);
    const later = second.filter((w): w is ScoreWrite => w !== null);
    const two = await write(later);
    let accepted = 0;
    edits.forEach((e, i) => {
      const b: WriteResult = second[i] ? two[later.indexOf(second[i]!)]! : { saved: true };
      const bad = [one[i]!, b].filter((x): x is Extract<WriteResult, { saved: false }> => !x.saved);
      if (!bad.length) { accepted++; return; }
      const part = bad.length === 2 ? 'all' : bad[0]!.part;
      rejected.push({ playerId: e.playerId, hole: e.hole, reason: 'stale', part, current: bad.at(-1)!.current });
    });
    return { accepted, rejected };
  });
}

/** Finish (locks the card; everyone still playing needs every score) or reopen it. Keep its two inputs, as for saveRoundScores. */
export async function finishRound(roundId: string, finished = true): Promise<ActionResult<null>> {
  return closeRound(roundId, finished, false);
}

/** End a round everyone left early, on purpose (HQ #34). Its own action, so finishRound keeps its two inputs. */
export async function endRoundHere(roundId: string): Promise<ActionResult<null>> {
  return closeRound(roundId, true, true);
}

/** `endPartial`: close a round everyone left early. */
async function closeRound(roundId: string, finished: boolean, endPartial: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundForMe(admin, roundId, player.id);
    if (!r) throw new ActionError(ACT.notFound, 'Round not found');
    // HQ #34: decided from what is stored, never from the phone's copy. Reopening is always allowed.
    let partial = false;
    if (finished) {
      const { completion: c, order } = await storedRound(admin, r);
      if (c.allLeft) {
        if (!endPartial) throw new ActionError(ACT.allLeft, 'Nobody is still playing. Use “End the round here” to close it');
        partial = true;
      } else if (!c.canFinish) {
        const list = byPlayer(order, c.missing).map((x) => `${x.name}: ${x.text}`);
        throw new ActionError(ACT.holesMissing, `Not finished. Still needed: ${list.join(' · ')}`, list);
      }
    }
    const { data: before } = await admin.from('casual_rounds').select('finished_at').eq('id', roundId).maybeSingle();
    const wasFinished = !!before?.finished_at;
    const finishedAt = finished ? new Date().toISOString() : null;
    const { data: row, error } = await admin.from('casual_rounds').update({ finished_at: finishedAt }).eq('id', roundId).select('id, tee_id, created_at, finished_at, play_date').single();
    if (error) throw new Error(error.message);
    // Save the weather it was played in (Batch 6 step 5) after replying, so finishing stays quick.
    if (finished && row) after(() => saveCasualRoundWeather(createAdminClient(), row as { id: string; tee_id: string; created_at: string; finished_at: string | null; play_date: string }));
    // Followers hear about it (store apps, 2026-12-14). Only the first time it's marked finished.
    // A round everyone left is closed quietly (Stephen, Dec 22).
    if (finished && row && !wasFinished && !partial) afterReply(() => notifyRoundFinished(createAdminClient(), getPusher(), roundId));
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

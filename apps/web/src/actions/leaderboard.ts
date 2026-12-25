'use server';
import { watchOpen } from '@/lib/watch';
import { z } from 'zod';
import { DEFAULT_QUOTA, DEFAULT_STABLEFORD, advanceCount, playInCut, quotaLeaderboard, stablefordLeaderboard, type LeaderboardRow, type StablefordTable } from '@hgt/scoring';
import { playInCards } from '@/lib/playIn';
import { requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeeInfo } from '@/lib/courses';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { playInBoard } from '@/lib/playIn';
import { eventBoard, type EventRow, type RoundRows } from '@/lib/eventBoard';
import { bestRoundOnly } from '@/lib/pointsCore';
import { bracketRoundIds } from '@/lib/bracketRounds';
import { teamBoardRows, type TeamMemberView } from '@/lib/teamBoard';
import { allRows } from '@/lib/allRows';
import { countedScores, holesToFinish } from '@/lib/roundHoles';

export type BoardRow = LeaderboardRow & {
  name: string;
  homeClub: string | null;
  photoVersion: number;
  /** The player's group has locked its card (both signatures in). */
  signed: boolean;
  /** Inside the play-in cut, set only once every player has finished 18. */
  advancing: boolean;
  /** Withdrawn / no-show (WD): listed last, position 0 (none), never advancing. */
  withdrawn: boolean;
  /** Stableford: points so far. Quota: points minus quota (+ beats it). Null in stroke play. */
  points: number | null;
  /** Quota events: the player's quota and points earned so far (null otherwise). */
  quota: number | null;
  quotaPoints: number | null;
  /** Points formats: points per hole (index = hole − 1), null where not played. */
  holePoints?: (number | null)[];
  /** Best ball: the row is a team (playerId = team id, name "Smith/Edwards"). */
  members?: TeamMemberView[];
  /** Best ball: the players' playing handicaps, "9,14". */
  handicaps?: string;
  /** Individual rows: gross per hole (index = hole − 1, null not played) and who they played with. */
  card?: (number | null)[];
  playedWith?: string[];
};
export type RoundLeaderboard = {
  rows: BoardRow[];
  /** Spots that advance (match-play round 1 only), else null. */
  cutLine: number | null;
  eventName: string;
  roundNumber: number;
  mode: 'gross' | 'net';
  scoring: Scoring;
  /** Points formats: the points for a par (colours the hole-by-hole grid); null in stroke play. */
  parPoints: number | null;
  /** Players the viewer follows (0031): pinned at the top and starred. */
  following: string[];
  /** Flights (0036): player id -> 'A'..'D'; empty when the event has none (or teams). */
  flights: Record<string, string>;
  /** Par per hole (index = hole − 1), for the scorecards. */
  pars: number[];
  /** Rain-shortened round (0043): the hole numbers that count; null = every hole. */
  holesCounted: number[] | null;
  /** Play suspended (0043): scores pause until the commissioner resumes. */
  suspended: boolean;
};
export type Scoring = 'strokes' | 'stableford' | 'quota' | 'best_ball' | 'shamble';

const uuid = z.string().uuid('Invalid id');

/** Who the viewer follows (empty if the follows table is not there yet). */
async function followingOf(supabase: Awaited<ReturnType<typeof createServerClient>>, me: string): Promise<string[]> {
  const { data, error } = await supabase.from('follows').select('followee_id').eq('follower_id', me);
  return error ? [] : ((data ?? []) as { followee_id: string }[]).map((f) => f.followee_id);
}
/** The event's flights: player id -> letter (registered players with a flight). */
async function flightsOf(supabase: Awaited<ReturnType<typeof createServerClient>>, eventId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('registrations').select('player_id, flight').eq('event_id', eventId).eq('status', 'registered');
  if (error) return {};
  return Object.fromEntries(((data ?? []) as { player_id: string; flight?: string | null }[]).filter((r) => r.flight).map((r) => [r.player_id, r.flight as string]));
}
const HOLES = 18;

/**
 * Standings for one round. Reads with the signed-in user's client, so RLS hides rounds of
 * draft events (-> 'not_found'); never touches groups.code or players.pin_hash.
 * Cards cover holes 1-18 only; extra (tiebreak) holes are ignored. Withdrawn players (WD,
 * group_players.withdrawn) are listed after everyone else with no position.
 */
export async function getRoundLeaderboard(roundId: string): Promise<ActionResult<RoundLeaderboard>> {
  const { player: viewer } = await requireUser();
  return roundBoard(await createServerClient(), roundId, viewer.id);
}

type Db = Awaited<ReturnType<typeof createServerClient>>;

/** The round board read with `supabase` (the user's client, or the service role for the TV link). */
async function roundBoard(supabase: Db, roundId: string, viewerId: string | null): Promise<ActionResult<RoundLeaderboard>> {
  return toResult(async () => {
    const id = uuid.parse(roundId);
    const notFound = new ActionError(ACT.notFound, 'Round not found');

    // Asked in three steps, each step's reads at once (speed, Dec 2026: it was ~10 trips in a row).
    const followingP = viewerId ? followingOf(supabase, viewerId) : Promise.resolve([] as string[]);
    const [{ data: round, error: rErr }, { data: groups, error: gErr }] = await Promise.all([
      supabase.from('rounds').select('id, event_id, round_number, tee_id, holes_counted, suspended_at').eq('id', id).maybeSingle(),
      supabase.from('groups').select('id, locked').eq('round_id', id),
    ]);
    if (rErr) throw new Error(rErr.message);
    if (!round) throw notFound;
    if (gErr) throw new Error(gErr.message);
    const groupIds = (groups ?? []).map((g) => g.id as string);
    const lockedGroups = new Set((groups ?? []).filter((g) => g.locked).map((g) => g.id as string));
    const flightsP = flightsOf(supabase, round.event_id as string);

    const [{ data: event, error: eErr }, [gpRes, scoreRows], tee] = await Promise.all([
      supabase
        .from('events')
        .select('id, name, format, status, handicap_mode, scoring, stableford_points, scores_per_hole')
        .eq('id', round.event_id)
        .maybeSingle(),
      groupIds.length
        ? Promise.all([
            supabase.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', groupIds),
            allRows((a, b) => supabase.from('scores').select('group_id, player_id, hole, gross').in('group_id', groupIds).order('id').range(a, b)),
          ])
        : Promise.resolve([{ data: [], error: null }, []] as const),
      getTeeInfo(round.tee_id, supabase),
    ]);
    if (eErr) throw new Error(eErr.message);
    if (!event || event.status === 'draft') throw notFound;
    const mode: 'gross' | 'net' = event.handicap_mode === 'net' ? 'net' : 'gross';
    if (gpRes.error) throw new Error(gpRes.error.message);
    const members = (gpRes.data ?? []) as { group_id: string; player_id: string; playing_handicap: number | null; withdrawn?: boolean | null }[];
    const holesCounted = ((round as { holes_counted?: number[] | null }).holes_counted ?? null) || null;
    const suspended = !!(round as { suspended_at?: string | null }).suspended_at;
    const scores = countedScores(scoreRows as { player_id: string; hole: number; gross: number | null }[], holesCounted);

    const playerIds = members.map((m) => m.player_id);
    const { data: names, error: nErr } = playerIds.length
      ? await supabase.from('public_players').select('id, name, home_club, photo_version').in('id', playerIds)
      : { data: [] as { id: string; name: string; home_club: string | null; photo_version: number | null }[], error: null };
    if (nErr) throw new Error(nErr.message);
    const nameOf = new Map((names ?? []).map((p) => [p.id as string, p.name as string]));
    const personOf = new Map((names ?? []).map((p) => [p.id as string, p as { home_club: string | null; photo_version: number | null }]));

    const pars = [...tee.holes].sort((a, b) => a.number - b.number).map((h) => h.par);
    const { board: strokeBoard, withdrawn } = playInBoard(members, scores, tee, mode);
    const scoring: Scoring =
      event.format !== 'match_play' && (event.scoring === 'stableford' || event.scoring === 'quota' || event.scoring === 'best_ball' || event.scoring === 'shamble') ? event.scoring : 'strokes';
    if (scoring === 'best_ball' || scoring === 'shamble') {
      // One row per team: the best scores (best ball) or best Stableford points (shamble) on each hole
      // of the team's players (any group) count.
      const [tRes, tmRes] = await Promise.all([
        supabase.from('teams').select('id, name, sort_order').eq('event_id', event.id),
        supabase.from('team_members').select('team_id, player_id').eq('event_id', event.id),
      ]);
      if (tRes.error) throw new Error(tRes.error.message);
      if (tmRes.error) throw new Error(tmRes.error.message);
      const teams = ((tRes.data ?? []) as { id: string; name: string; sort_order: number }[])
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((t) => ({ teamId: t.id, name: t.name, playerIds: (tmRes.data ?? []).filter((m) => m.team_id === t.id).map((m) => m.player_id as string) }));
      const people = members.map((m) => ({
        playerId: m.player_id,
        name: nameOf.get(m.player_id) ?? 'Unknown player',
        homeClub: personOf.get(m.player_id)?.home_club ?? null,
        photoVersion: Number(personOf.get(m.player_id)?.photo_version ?? 0),
        playing: m.playing_handicap ?? 0,
        withdrawn: m.withdrawn === true,
        signed: lockedGroups.has(m.group_id),
      }));
      const perHole = Math.min(4, Math.max(1, Number(event.scores_per_hole) || 1)); // 3–4: every score counts (imported LIV events, 0041)
      const rows: BoardRow[] = teamBoardRows(teams, people, playInCards(members, scores), tee, mode, perHole, scoring === 'shamble' ? ((event.stableford_points as StablefordTable | null) ?? DEFAULT_STABLEFORD) : null).map((t) => ({
        ...t, advancing: false, quota: null, quotaPoints: null,
      }));
      const parPoints = scoring === 'shamble' ? ((event.stableford_points as StablefordTable | null) ?? DEFAULT_STABLEFORD).par : null;
      return { rows, cutLine: null, eventName: event.name as string, roundNumber: round.round_number as number, mode, scoring, parPoints, following: await followingP, flights: {}, holesCounted, suspended, pars };
    }
    const pointsOf = new Map<string, number>();
    const quotaOf = new Map<string, { quota: number; points: number }>();
    const holesOf = new Map<string, (number | null)[]>();
    let parPoints: number | null = null;
    let board = strokeBoard;
    if (scoring === 'stableford') {
      // Most points first: re-rank the same rows by Stableford points.
      const table = (event.stableford_points as StablefordTable | null) ?? DEFAULT_STABLEFORD;
      const cards = playInCards(members.filter((m) => !m.withdrawn), scores);
      const sf = stablefordLeaderboard(cards, tee, mode, table);
      const byId = new Map(strokeBoard.map((r) => [r.playerId, r]));
      board = sf.map((r) => ({ ...byId.get(r.playerId)!, position: r.position, tied: r.tied }));
      parPoints = table.par;
      for (const r of sf) {
        pointsOf.set(r.playerId, r.points);
        holesOf.set(r.playerId, r.holePoints);
      }
      for (const r of stablefordLeaderboard(playInCards(members.filter((m) => m.withdrawn), scores), tee, mode, table)) pointsOf.set(r.playerId, r.points);
    } else if (scoring === 'quota') {
      // Best result (points − quota) first; points come from gross scores.
      const table = (event.stableford_points as StablefordTable | null) ?? DEFAULT_QUOTA;
      parPoints = table.par;
      const q = quotaLeaderboard(playInCards(members.filter((m) => !m.withdrawn), scores), tee, table, holesCounted);
      const byId = new Map(strokeBoard.map((r) => [r.playerId, r]));
      board = q.map((r) => ({ ...byId.get(r.playerId)!, position: r.position, tied: r.tied }));
      for (const r of [...q, ...quotaLeaderboard(playInCards(members.filter((m) => m.withdrawn), scores), tee, table, holesCounted)]) {
        pointsOf.set(r.playerId, r.result);
        holesOf.set(r.playerId, r.holePoints);
        quotaOf.set(r.playerId, { quota: r.quota, points: r.points });
      }
    }

    let cutLine: number | null = null;
    if (event.format === 'match_play' && round.round_number === 1) {
      const { data: regs, error: cErr } = await supabase
        .from('registrations')
        .select('player_id')
        .eq('event_id', event.id)
        .eq('status', 'registered');
      if (cErr) throw new Error(cErr.message);
      cutLine = advanceCount((regs ?? []).length);
    }
    const finished = board.filter((r) => r.thru === holesToFinish(HOLES, holesCounted));
    const advanced = new Set(
      cutLine !== null && board.length > 0 && finished.length === board.length ? playInCut(finished, cutLine).advanced : [],
    );

    const groupOf = new Map(members.map((m) => [m.player_id, m.group_id]));
    // Scorecards: each player's gross by hole and the others in their group.
    const cardOf = new Map<string, (number | null)[]>();
    for (const sc of scores) {
      if (sc.hole < 1 || sc.hole > 18) continue;
      const c = cardOf.get(sc.player_id) ?? Array.from({ length: 18 }, () => null as number | null);
      c[sc.hole - 1] = sc.gross;
      cardOf.set(sc.player_id, c);
    }
    const mates = (pid: string) => members.filter((m) => m.group_id === groupOf.get(pid) && m.player_id !== pid).map((m) => nameOf.get(m.player_id) ?? 'Player').sort((a, b) => a.localeCompare(b));
    const row = (r: LeaderboardRow, wd: boolean): BoardRow => ({
      ...r,
      name: nameOf.get(r.playerId) ?? 'Unknown player',
      homeClub: personOf.get(r.playerId)?.home_club ?? null,
      photoVersion: Number(personOf.get(r.playerId)?.photo_version ?? 0),
      signed: lockedGroups.has(groupOf.get(r.playerId) ?? ''),
      advancing: !wd && advanced.has(r.playerId),
      withdrawn: wd,
      points: scoring !== 'strokes' ? (pointsOf.get(r.playerId) ?? 0) : null,
      quota: quotaOf.get(r.playerId)?.quota ?? null,
      quotaPoints: quotaOf.get(r.playerId)?.points ?? null,
      ...(holesOf.has(r.playerId) ? { holePoints: holesOf.get(r.playerId) } : {}),
      ...(cardOf.has(r.playerId) ? { card: cardOf.get(r.playerId) } : {}),
      playedWith: mates(r.playerId),
    });
    const rows: BoardRow[] = [...board.map((r) => row(r, false)), ...withdrawn.map((r) => row(r, true))];
    return { rows, cutLine, eventName: event.name as string, roundNumber: round.round_number as number, mode, scoring, parPoints, following: await followingP, flights: await flightsP, holesCounted, suspended, pars };
  });
}

export type EventLeaderboard = {
  eventName: string;
  mode: 'gross' | 'net';
  /** 0050: only each player's best finished round counts. */
  bestOnly: boolean;
  roundNumbers: number[];
  scoring: Scoring;
  rows: EventRow[];
  following: string[];
  flights: Record<string, string>;
};

/**
 * The whole-event leaderboard of a multi-round stroke event: each stroke round's board (same reads
 * and RLS as getRoundLeaderboard) combined by eventBoard. Bracket match rounds are left out.
 */
export async function getEventLeaderboard(eventId: string): Promise<ActionResult<EventLeaderboard>> {
  const { player: viewer } = await requireUser();
  return eventBoardWith(await createServerClient(), eventId, viewer.id);
}

async function eventBoardWith(supabase: Db, eventId: string, viewerId: string | null): Promise<ActionResult<EventLeaderboard>> {
  return toResult(async () => {
    const id = uuid.parse(eventId);
    // The event, its rounds and each round's board are read at once (speed, Dec 2026).
    const [{ data: event, error: eErr }, { data: roundRows, error: rErr }, matchRounds, bestOnly] = await Promise.all([
      supabase.from('events').select('id, name, status, handicap_mode').eq('id', id).maybeSingle(),
      supabase.from('rounds').select('id, round_number, kind, cancelled_at').eq('event_id', id).eq('kind', 'stroke'),
      bracketRoundIds(supabase, id),
      bestRoundOnly(supabase, id),
    ]);
    if (eErr) throw new Error(eErr.message);
    if (!event || event.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (rErr) throw new Error(rErr.message);
    const rounds = (roundRows ?? []).filter((r) => !matchRounds.has(r.id) && !(r as { cancelled_at?: string | null }).cancelled_at).sort((a, b) => a.round_number - b.round_number);
    const results = await Promise.all(rounds.map((r) => roundBoard(supabase, r.id, viewerId)));
    const boards: RoundRows[] = [];
    let scoring: Scoring = 'strokes';
    let following: string[] = [];
    let flights: Record<string, string> = {};
    for (const [i, res] of results.entries()) {
      if (!res.ok) throw new ActionError(res.code ?? ACT.notFound, res.error);
      boards.push({ roundNumber: rounds[i]!.round_number, rows: res.data.rows, holes: holesToFinish(HOLES, res.data.holesCounted) });
      scoring = res.data.scoring;
      following = res.data.following;
      flights = res.data.flights;
    }
    const mode: 'gross' | 'net' = event.handicap_mode === 'net' ? 'net' : 'gross';
    const teamGame = scoring === 'best_ball' || scoring === 'shamble';
    if (!rounds.length) {
      [following, flights] = await Promise.all([viewerId ? followingOf(supabase, viewerId) : Promise.resolve([]), teamGame ? Promise.resolve({}) : flightsOf(supabase, id)]);
    }
    return { eventName: event.name as string, mode, bestOnly, roundNumbers: rounds.map((r) => r.round_number), scoring, rows: eventBoard(boards, mode, scoring === 'best_ball' ? 'strokes' : scoring === 'shamble' ? 'stableford' : scoring, bestOnly), following, flights: teamGame ? {} : flights };
  });
}

/** Public Watch pages (no sign-in, switched on by a commissioner): a round board; drafts are not found. */
export async function getWatchRound(roundId: string): Promise<ActionResult<RoundLeaderboard>> {
  const nf = { ok: false as const, code: ACT.notFound, error: 'Not found' };
  if (!(await watchOpen())) return nf;
  const admin = createAdminClient() as unknown as Db;
  const id = uuid.safeParse(roundId);
  if (!id.success) return nf;
  const { data: r } = await admin.from('rounds').select('event_id, events(status)').eq('id', id.data).maybeSingle();
  const status = (r?.events as unknown as { status: string } | null)?.status;
  if (!r || !status || status === 'draft') return nf;
  // Profile photos stay for signed-in players: spectators see initials.
  const r2 = await roundBoard(admin, id.data, null);
  return r2.ok ? { ...r2, data: { ...r2.data, rows: r2.data.rows.map((x) => ({ ...x, photoVersion: 0 })) } } : r2;
}

/** Public Watch pages: the whole-event (Total) board. */
export async function getWatchEvent(eventId: string): Promise<ActionResult<EventLeaderboard>> {
  if (!(await watchOpen())) return { ok: false, code: ACT.notFound, error: 'Not found' };
  const r = await eventBoardWith(createAdminClient() as unknown as Db, eventId, null);
  return r.ok ? { ...r, data: { ...r.data, rows: r.data.rows.map((x) => ({ ...x, photoVersion: 0 })) } } : r;
}

export type TvBoard =
  | { kind: 'round'; eventName: string; board: RoundLeaderboard }
  | { kind: 'total'; eventName: string; board: EventLeaderboard };

/**
 * The TV link (0033): no sign-in; the event's private tv_links token is the key. Multi-round events show the
 * Total board, others the latest round with scores (else round 1). Read with the service role after the
 * token check, so it shows exactly what a signed-in player sees (no codes or private columns).
 */
export async function getTvBoard(token: string): Promise<ActionResult<TvBoard>> {
  return toResult(async () => {
    const t = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/, 'Invalid link').parse(token);
    const admin = createAdminClient() as unknown as Db;
    const { data: link, error: lErr } = await admin.from('tv_links').select('event_id').eq('token', t).maybeSingle();
    if (lErr) throw new Error(lErr.message);
    if (!link) throw new ActionError(ACT.notFound, 'This TV link is not active');
    const { data: ev, error } = await admin.from('events').select('id, name, status, format').eq('id', link.event_id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'This TV link is not active');
    const { data: roundRows } = await admin.from('rounds').select('id, round_number, kind, cancelled_at').eq('event_id', ev.id).eq('kind', 'stroke');
    const matchRounds = await bracketRoundIds(admin, ev.id as string);
    const rounds = (roundRows ?? []).filter((r) => !matchRounds.has(r.id as string) && !r.cancelled_at).sort((a, b) => (a.round_number as number) - (b.round_number as number));
    if (rounds.length === 0) throw new ActionError(ACT.notFound, 'This event has no leaderboard');
    if (rounds.length > 1) {
      const r = await eventBoardWith(admin, ev.id as string, null);
      if (!r.ok) throw new ActionError(r.code ?? ACT.notFound, r.error);
      return { kind: 'total', eventName: ev.name as string, board: r.data };
    }
    const r = await roundBoard(admin, rounds[0]!.id as string, null);
    if (!r.ok) throw new ActionError(r.code ?? ACT.notFound, r.error);
    return { kind: 'round', eventName: ev.name as string, board: r.data };
  });
}

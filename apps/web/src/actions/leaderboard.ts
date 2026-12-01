'use server';
import { z } from 'zod';
import { DEFAULT_QUOTA, DEFAULT_STABLEFORD, advanceCount, playInCut, quotaLeaderboard, stablefordLeaderboard, type LeaderboardRow, type StablefordTable } from '@hgt/scoring';
import { playInCards } from '@/lib/playIn';
import { requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { getTeeInfo } from '@/lib/courses';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { playInBoard } from '@/lib/playIn';
import { eventBoard, type EventRow, type RoundRows } from '@/lib/eventBoard';
import { bracketRoundIds } from '@/lib/bracketRounds';
import { teamBoardRows, type TeamMemberView } from '@/lib/teamBoard';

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
};
export type Scoring = 'strokes' | 'stableford' | 'quota' | 'best_ball' | 'shamble';

const uuid = z.string().uuid('Invalid id');

/** Who the viewer follows (empty if the follows table is not there yet). */
async function followingOf(supabase: Awaited<ReturnType<typeof createServerClient>>, me: string): Promise<string[]> {
  const { data, error } = await supabase.from('follows').select('followee_id').eq('follower_id', me);
  return error ? [] : ((data ?? []) as { followee_id: string }[]).map((f) => f.followee_id);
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
  return toResult(async () => {
    const id = uuid.parse(roundId);
    const supabase = await createServerClient();
    const notFound = new ActionError(ACT.notFound, 'Round not found');

    const { data: round, error: rErr } = await supabase
      .from('rounds')
      .select('id, event_id, round_number, tee_id')
      .eq('id', id)
      .maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!round) throw notFound;
    const { data: event, error: eErr } = await supabase
      .from('events')
      .select('id, name, format, status, handicap_mode, scoring, stableford_points, scores_per_hole')
      .eq('id', round.event_id)
      .maybeSingle();
    if (eErr) throw new Error(eErr.message);
    if (!event || event.status === 'draft') throw notFound;
    const mode: 'gross' | 'net' = event.handicap_mode === 'net' ? 'net' : 'gross';

    const { data: groups, error: gErr } = await supabase.from('groups').select('id, locked').eq('round_id', id);
    if (gErr) throw new Error(gErr.message);
    const groupIds = (groups ?? []).map((g) => g.id as string);
    const lockedGroups = new Set((groups ?? []).filter((g) => g.locked).map((g) => g.id as string));

    const [gpRes, scRes] = groupIds.length
      ? await Promise.all([
          supabase.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', groupIds),
          supabase.from('scores').select('group_id, player_id, hole, gross').in('group_id', groupIds),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (gpRes.error) throw new Error(gpRes.error.message);
    if (scRes.error) throw new Error(scRes.error.message);
    const members = (gpRes.data ?? []) as { group_id: string; player_id: string; playing_handicap: number | null; withdrawn?: boolean | null }[];
    const scores = (scRes.data ?? []) as { player_id: string; hole: number; gross: number | null }[];

    const playerIds = members.map((m) => m.player_id);
    const { data: names, error: nErr } = playerIds.length
      ? await supabase.from('public_players').select('id, name, home_club, photo_version').in('id', playerIds)
      : { data: [] as { id: string; name: string; home_club: string | null; photo_version: number | null }[], error: null };
    if (nErr) throw new Error(nErr.message);
    const nameOf = new Map((names ?? []).map((p) => [p.id as string, p.name as string]));
    const personOf = new Map((names ?? []).map((p) => [p.id as string, p as { home_club: string | null; photo_version: number | null }]));

    const tee = await getTeeInfo(round.tee_id);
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
      const perHole = event.scores_per_hole === 2 ? 2 : 1;
      const rows: BoardRow[] = teamBoardRows(teams, people, playInCards(members, scores), tee, mode, perHole, scoring === 'shamble' ? ((event.stableford_points as StablefordTable | null) ?? DEFAULT_STABLEFORD) : null).map((t) => ({
        ...t, advancing: false, quota: null, quotaPoints: null,
      }));
      const parPoints = scoring === 'shamble' ? ((event.stableford_points as StablefordTable | null) ?? DEFAULT_STABLEFORD).par : null;
      return { rows, cutLine: null, eventName: event.name as string, roundNumber: round.round_number as number, mode, scoring, parPoints, following: await followingOf(supabase, viewer.id) };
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
      const q = quotaLeaderboard(playInCards(members.filter((m) => !m.withdrawn), scores), tee, table);
      const byId = new Map(strokeBoard.map((r) => [r.playerId, r]));
      board = q.map((r) => ({ ...byId.get(r.playerId)!, position: r.position, tied: r.tied }));
      for (const r of [...q, ...quotaLeaderboard(playInCards(members.filter((m) => m.withdrawn), scores), tee, table)]) {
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
    const finished = board.filter((r) => r.thru === HOLES);
    const advanced = new Set(
      cutLine !== null && board.length > 0 && finished.length === board.length ? playInCut(finished, cutLine).advanced : [],
    );

    const groupOf = new Map(members.map((m) => [m.player_id, m.group_id]));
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
    });
    const rows: BoardRow[] = [...board.map((r) => row(r, false)), ...withdrawn.map((r) => row(r, true))];
    return { rows, cutLine, eventName: event.name as string, roundNumber: round.round_number as number, mode, scoring, parPoints, following: await followingOf(supabase, viewer.id) };
  });
}

export type EventLeaderboard = {
  eventName: string;
  mode: 'gross' | 'net';
  roundNumbers: number[];
  scoring: Scoring;
  rows: EventRow[];
  following: string[];
};

/**
 * The whole-event leaderboard of a multi-round stroke event: each stroke round's board (same reads
 * and RLS as getRoundLeaderboard) combined by eventBoard. Bracket match rounds are left out.
 */
export async function getEventLeaderboard(eventId: string): Promise<ActionResult<EventLeaderboard>> {
  const { player: viewer } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const supabase = await createServerClient();
    const { data: event, error: eErr } = await supabase.from('events').select('id, name, status, handicap_mode').eq('id', id).maybeSingle();
    if (eErr) throw new Error(eErr.message);
    if (!event || event.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    const { data: roundRows, error: rErr } = await supabase.from('rounds').select('id, round_number, kind').eq('event_id', id).eq('kind', 'stroke');
    if (rErr) throw new Error(rErr.message);
    const matchRounds = await bracketRoundIds(supabase, id);
    const rounds = (roundRows ?? []).filter((r) => !matchRounds.has(r.id)).sort((a, b) => a.round_number - b.round_number);
    const boards: RoundRows[] = [];
    let scoring: Scoring = 'strokes';
    for (const r of rounds) {
      const res = await getRoundLeaderboard(r.id);
      if (!res.ok) throw new ActionError(res.code ?? ACT.notFound, res.error);
      boards.push({ roundNumber: r.round_number, rows: res.data.rows });
      scoring = res.data.scoring;
    }
    const mode: 'gross' | 'net' = event.handicap_mode === 'net' ? 'net' : 'gross';
    return { eventName: event.name as string, mode, roundNumbers: rounds.map((r) => r.round_number), scoring, rows: eventBoard(boards, mode, scoring === 'best_ball' ? 'strokes' : scoring === 'shamble' ? 'stableford' : scoring), following: await followingOf(supabase, viewer.id) };
  });
}

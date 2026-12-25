import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  awardPoints,
  bracketFinishPositions,
  pointsTable,
  rankWithTies,
  strokePlayLeaderboard,
  stablefordLeaderboard,
  quotaLeaderboard,
  bestBallLeaderboard,
  ryderAwards,
  shambleLeaderboard,
  teamAwardPoints,
  type TeamPlacing,
  DEFAULT_STABLEFORD,
  DEFAULT_QUOTA,
  type StablefordTable,
  type Placing,
  type TeeInfo,
} from '@hgt/scoring';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { findBracket } from '@/lib/bracketCore';
import { getTeeInfo } from '@/lib/courses';
import { playInCards, type PlayInMember, type PlayInScore } from '@/lib/playIn';
import { loadRyderBoard } from '@/lib/ryderBoard';
import { countedScores, holesToFinish } from '@/lib/roundHoles';
import { withPointsOptions } from '@/lib/pointsOptions';

/**
 * Event points with the service-role client (callers check the commissioner): the event's
 * placings (bracket finish, or the stroke-play total over every stroke round), the season's
 * points table for the event type, and the award rows those give.
 */

export type PointsEvent = {
  id: string;
  season_id: string;
  name: string;
  event_type: string;
  format: string | null;
  status: string;
  handicap_mode: 'gross' | 'net' | null;
  scoring?: string | null;
  stableford_points?: unknown;
  scores_per_hole?: number | null;
  team_points?: string | null;
  team_match?: string | null;
  rc_points_per_point?: number | string | null;
  rc_winner_bonus?: number | string | null;
  playoff_winner_id?: string | null;
  /** 0045: 2 = double points; individual points on top of team points (LIV style); no season points. */
  points_multiplier?: number | string | null;
  individual_points?: (number | string)[] | null;
  no_points?: boolean | null;
  /** 0050: only each player's (or team's) best finished round counts. */
  best_round_only?: boolean | null;
};
export type Computed = { playerId: string; points: number };
export type AwardRow = { player_id: string; points: number; override: boolean };

export async function loadPointsEvent(admin: SupabaseClient, eventId: string): Promise<PointsEvent> {
  const { data, error } = await admin
    .from('events')
    .select('id, season_id, name, event_type, format, status, handicap_mode, scoring, stableford_points, scores_per_hole, team_points, team_match, rc_points_per_point, rc_winner_bonus, playoff_winner_id, points_multiplier, individual_points, no_points')
    .eq('id', eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Event not found');
  return { ...(data as PointsEvent), best_round_only: await bestRoundOnly(admin, eventId) };
}

/** The event's best-round-only setting (0050); false when the column is not on the database yet. */
export async function bestRoundOnly(client: SupabaseClient, eventId: string): Promise<boolean> {
  const { data, error } = await client.from('events').select('best_round_only').eq('id', eventId).maybeSingle();
  return !error && (data as { best_round_only?: boolean } | null)?.best_round_only === true;
}

/**
 * The season's points_tables row for the event type, values as stored (commissioners may
 * have edited them); pointsTable(500) only when the season has no row for the type.
 */
export async function eventTable(admin: SupabaseClient, ev: PointsEvent): Promise<{ table: number[]; source: 'season' | 'default' }> {
  const { data, error } = await admin
    .from('points_tables')
    .select('table_values')
    .eq('season_id', ev.season_id)
    .eq('event_type', ev.event_type)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const values = (data as { table_values: unknown[] | null } | null)?.table_values;
  if (!Array.isArray(values)) return { table: pointsTable(500), source: 'default' };
  return { table: values.map(Number), source: 'season' };
}

/** Match play: the drawn bracket with a decided final, else 'bracket_incomplete'. Non-advancers have no placing. */
async function bracketPlacings(admin: SupabaseClient, ev: PointsEvent): Promise<Placing[]> {
  const row = await findBracket(admin, ev.id);
  const bracket = row?.state.bracket;
  const final = bracket?.matches.find((m) => m.round === bracket.rounds);
  if (!bracket || !final || final.winner === null) {
    throw new ActionError(ACT.bracketIncomplete, !bracket ? 'The bracket has not been drawn' : 'The bracket final has not been decided');
  }
  return bracketFinishPositions(bracket);
}

type Member = PlayInMember & { group_id: string };

/**
 * Stroke play: every card (group) with a player still in must be locked ('cards_unsigned').
 * A player is placed only with a complete card (every hole of the tee) in every stroke round
 * and no withdrawal; placings rank the total over the rounds (net or gross, the event's
 * handicap mode), equal totals tied. Stableford events rank total points, most first; quota events the total of points − quota.
 */
export async function strokePlacings(admin: SupabaseClient, ev: PointsEvent): Promise<Placing[]> {
  const { data: rounds, error: rErr } = await admin.from('rounds').select('id, tee_id, kind, cancelled_at, holes_counted').eq('event_id', ev.id).eq('kind', 'stroke');
  if (rErr) throw new Error(rErr.message);
  // A cancelled round (0042) stays on record but does not count.
  const roundList = ((rounds ?? []) as { id: string; tee_id: string; cancelled_at?: string | null; holes_counted?: number[] | null }[]).filter((r) => !r.cancelled_at);
  if (roundList.length === 0) throw new ActionError(ACT.noGroups, 'The event has no stroke rounds');
  const { data: groups, error: gErr } = await admin.from('groups').select('id, round_id, locked').in('round_id', roundList.map((r) => r.id));
  if (gErr) throw new Error(gErr.message);
  const groupList = (groups ?? []) as { id: string; round_id: string; locked: boolean }[];
  if (groupList.length === 0) throw new ActionError(ACT.noGroups, 'The event has no groups');
  const groupIds = groupList.map((g) => g.id);

  const { data: gp, error: mErr } = await admin.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', groupIds);
  if (mErr) throw new Error(mErr.message);
  const members = (gp ?? []) as Member[];
  const unsigned = groupList.filter((g) => !g.locked && members.some((m) => m.group_id === g.id && !m.withdrawn)).length;
  if (unsigned > 0) {
    throw new ActionError(ACT.cardsUnsigned, `Every card must be signed first: ${unsigned} card${unsigned === 1 ? '' : 's'} not signed`);
  }

  // One query per card keeps each well under PostgREST's row cap.
  const scoreLists = await Promise.all(
    groupIds.map(async (gid) => {
      const { data, error } = await admin.from('scores').select('player_id, hole, gross').eq('group_id', gid);
      if (error) throw new Error(error.message);
      return [gid, (data ?? []) as PlayInScore[]] as const;
    }),
  );
  const scoresOf = new Map(scoreLists);

  const mode: 'gross' | 'net' = ev.handicap_mode === 'net' ? 'net' : 'gross';
  const stableford = ev.scoring === 'stableford';
  const quota = ev.scoring === 'quota';
  const table = (ev.stableford_points as StablefordTable | null) ?? (quota ? DEFAULT_QUOTA : DEFAULT_STABLEFORD);
  const tees = new Map<string, Promise<TeeInfo>>();
  const teeOf = (id: string) => {
    if (!tees.has(id)) tees.set(id, getTeeInfo(id, admin));
    return tees.get(id)!;
  };

  // Team formats: best ball ranks teams (keyed by team id) by counting strokes, shamble by team points.
  const shamble = ev.scoring === 'shamble';
  const bestBall = ev.scoring === 'best_ball' || shamble;
  const teams = bestBall ? await eventTeams(admin, ev.id) : [];
  const totals = new Map<string, number>();
  const out = new Set<string>();
  // Best round only (0050): the better finished round counts (to par, so different courses compare fairly);
  // anyone with at least one finished round is placed.
  const best = ev.best_round_only === true;
  for (const [k, round] of roundList.entries()) {
    const tee = await teeOf(round.tee_id);
    const inRound = new Set(groupList.filter((g) => g.round_id === round.id).map((g) => g.id));
    // Rain-shortened (0043): only the counted holes, finished once every counted hole is in.
    const need = holesToFinish(tee.holes.length, round.holes_counted);
    const scoresIn = (gid: string) => countedScores(scoresOf.get(gid) ?? [], round.holes_counted);
    const complete = new Map<string, number>();
    if (bestBall) {
      // Teams' players may be in different groups: one board over every card in the round.
      // Keys are team ids here; a team is placed with every hole finished in every round.
      const cards = [...inRound].flatMap((gid) => playInCards(members.filter((m) => m.group_id === gid && !m.withdrawn), scoresIn(gid)));
      const perHole = Math.min(4, Math.max(1, Number(ev.scores_per_hole) || 1)); // 3–4: every score counts (imported LIV events, 0041)
      if (shamble) {
        // Most points wins: negated for the lowest-first ranking.
        for (const r of shambleLeaderboard(teams, cards, tee, mode, perHole, table)) {
          if (r.thru === need) complete.set(r.teamId, -r.points);
        }
      } else {
        for (const r of bestBallLeaderboard(teams, cards, tee, mode, perHole)) {
          if (r.thru === need) complete.set(r.teamId, best ? r.toPar : r.strokes);
        }
      }
    }
    for (const gid of bestBall ? [] : inRound) {
      const ms = members.filter((m) => m.group_id === gid);
      for (const m of ms) if (m.withdrawn) out.add(m.player_id);
      const cards = playInCards(ms.filter((m) => !m.withdrawn), scoresIn(gid));
      if (quota) {
        // Best result (points − quota) wins: negated for the lowest-first ranking.
        for (const r of quotaLeaderboard(cards, tee, table, round.holes_counted)) {
          if (r.thru === need) complete.set(r.playerId, -r.result);
        }
      } else if (stableford) {
        // Points are better when higher: store them negated so the same lowest-first ranking applies.
        for (const r of stablefordLeaderboard(cards, tee, mode, table)) {
          if (r.thru === need) complete.set(r.playerId, -r.points);
        }
      } else {
        for (const r of strokePlayLeaderboard(cards, tee, mode)) {
          if (r.thru === need) complete.set(r.playerId, best ? r.toPar : mode === 'net' ? r.net : r.gross);
        }
      }
    }
    if (best) {
      for (const [p, t] of complete) totals.set(p, Math.min(totals.get(p) ?? Infinity, t));
      continue;
    }
    if (k === 0) for (const [p, t] of complete) totals.set(p, t);
    for (const p of [...totals.keys()]) {
      const t = complete.get(p);
      if (t === undefined) totals.delete(p);
      else if (k > 0) totals.set(p, totals.get(p)! + t);
    }
  }
  if (!bestBall) for (const p of out) totals.delete(p);
  if (bestBall) return rankWithTies([...totals.entries()], ([, t]) => t).map(({ item, position, tied }) => ({ playerId: item[0], position, tied }));
  // Withdrawn mid-event (injury, 0043): the commissioner's choice stands even if a card got filled in later:
  // 'none' is not placed, 'last' is behind every finisher (tied with each other).
  const { data: wd } = await admin.from('registrations').select('player_id, wd_points').eq('event_id', ev.id);
  const wdRows = ((wd ?? []) as { player_id: string; wd_points?: string | null }[]).filter((r) => r.wd_points);
  for (const r of wdRows) totals.delete(r.player_id);
  const placed = rankWithTies([...totals.entries()], ([, t]) => t).map(({ item, position, tied }) => ({ playerId: item[0], position, tied }));
  const last = wdRows.filter((r) => r.wd_points === 'last').map((r) => r.player_id);
  return [...placed, ...last.map((playerId) => ({ playerId, position: placed.length + 1, tied: last.length > 1 }))];
}

/**
 * Ryder Cup: every card signed and every match decided ('cards_unsigned'); a tie needs the playoff
 * winner. Each player: points per match point won + the bonus for the winning team.
 */
async function ryderAwardsFor(admin: SupabaseClient, ev: PointsEvent): Promise<{ awards: Computed[]; table: number[]; source: 'season' | 'default' }> {
  const board = await loadRyderBoard(admin, ev.id);
  if (board.teeTimes.length === 0) throw new ActionError(ACT.noGroups, 'The Ryder Cup has no tee times yet');
  if (!board.signed || !board.complete) throw new ActionError(ACT.cardsUnsigned, 'Every Ryder Cup card must be finished and signed first');
  if (!board.winner) throw new ActionError(ACT.invalid, 'The cup is tied: record the chipping playoff winner on the Ryder Cup board');
  const awards = ryderAwards(board.teeTimes, Number(ev.rc_points_per_point ?? 0), Number(ev.rc_winner_bonus ?? 0), board.winner);
  return { awards, table: [], source: 'default' };
}

/** The event's teams with their players (service role). */
async function eventTeams(admin: SupabaseClient, eventId: string): Promise<{ teamId: string; playerIds: string[] }[]> {
  const { data, error } = await admin.from('team_members').select('team_id, player_id').eq('event_id', eventId);
  if (error) throw new Error(error.message);
  const byTeam = new Map<string, string[]>();
  for (const m of (data ?? []) as { team_id: string; player_id: string }[]) byTeam.set(m.team_id, [...(byTeam.get(m.team_id) ?? []), m.player_id]);
  if (byTeam.size === 0) throw new ActionError(ACT.noGroups, 'The event has no teams');
  return [...byTeam.entries()].map(([teamId, playerIds]) => ({ teamId, playerIds }));
}

/** The awards the event earns now (no DB writes). Throws 'bracket_incomplete' / 'cards_unsigned'. */
export async function computeAwards(
  admin: SupabaseClient,
  ev: PointsEvent,
): Promise<{ awards: Computed[]; table: number[]; source: 'season' | 'default' }> {
  const base = await baseAwards(admin, ev);
  // LIV style (0045): team events can also give each player points for their own place over the cards.
  const team = ev.format !== 'match_play' && (ev.scoring === 'best_ball' || ev.scoring === 'shamble');
  const extra = team && ev.individual_points?.length
    ? awardPoints(await strokePlacings(admin, { ...ev, scoring: 'strokes' }), ev.individual_points.map(Number))
    : [];
  return { ...base, awards: withPointsOptions(base.awards, extra, { multiplier: ev.points_multiplier, noPoints: ev.no_points }) };
}

async function baseAwards(
  admin: SupabaseClient,
  ev: PointsEvent,
): Promise<{ awards: Computed[]; table: number[]; source: 'season' | 'default' }> {
  if (ev.format === 'ryder_cup') return ryderAwardsFor(admin, ev);
  const placings = ev.format === 'match_play' ? await bracketPlacings(admin, ev) : await strokePlacings(admin, ev);
  const { table, source } = await eventTable(admin, ev);
  const teamBracket = ev.format === 'match_play' && !!ev.team_match;
  if (teamBracket || (ev.format !== 'match_play' && (ev.scoring === 'best_ball' || ev.scoring === 'shamble'))) {
    // Placings are teams here: team bracket entrants, or strokePlacings keyed by team id.
    const teams = await eventTeams(admin, ev.id);
    const teamPlacings: TeamPlacing[] = placings.map((p) => ({ teamId: p.playerId, position: p.position }));
    const members = Object.fromEntries(teams.map((t) => [t.teamId, t.playerIds]));
    return { awards: teamAwardPoints(teamPlacings, members, table, ev.team_points === 'full' || ev.team_points === 'winners_share' ? ev.team_points : 'average'), table, source };
  }
  return { awards: awardPoints(ev.event_type === 'championship' ? applyPlayoff(placings, ev.playoff_winner_id ?? null) : placings, table), table, source };
}

/** Players tied for 1st (more than one), or none. */
export function tiedLeaders(placings: Placing[]): string[] {
  const top = placings.filter((p) => p.position === 1);
  return top.length > 1 ? top.map((p) => p.playerId) : [];
}

/**
 * Season Championship: a tie for 1st goes to a playoff. The winner is 1st alone; the others tied
 * for 1st share 2nd. Without a recorded winner (one of the tied players) the event cannot be finalized.
 */
export function applyPlayoff(placings: Placing[], winnerId: string | null): Placing[] {
  const tied = tiedLeaders(placings);
  if (tied.length === 0) return placings;
  if (!winnerId || !tied.includes(winnerId)) throw new ActionError(ACT.invalid, 'There is a tie for 1st: record the playoff winner on the event page first');
  return placings.map((p) =>
    p.position !== 1 ? p : p.playerId === winnerId ? { ...p, position: 1, tied: false } : { ...p, position: 2, tied: tied.length > 2 },
  );
}

export async function awardRows(admin: SupabaseClient, eventId: string): Promise<AwardRow[]> {
  const { data, error } = await admin.from('points_awards').select('player_id, points, override').eq('event_id', eventId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as AwardRow[]).map((r) => ({ player_id: r.player_id, points: Number(r.points), override: r.override === true }));
}

/**
 * Replace the event's non-override rows with `computed`; override rows stay untouched (and
 * win over a computed value for the same player). Returns the rows now stored.
 */
export async function replaceAwards(admin: SupabaseClient, eventId: string, computed: Computed[]): Promise<AwardRow[]> {
  const before = await awardRows(admin, eventId);
  const overridden = new Set(before.filter((r) => r.override).map((r) => r.player_id));
  const { error: delErr } = await admin.from('points_awards').delete().eq('event_id', eventId).eq('override', false);
  if (delErr) throw new Error(delErr.message);
  const rows = computed
    .filter((a) => !overridden.has(a.playerId))
    .map((a) => ({ event_id: eventId, player_id: a.playerId, points: a.points, override: false }));
  if (rows.length) {
    const { error } = await admin.from('points_awards').insert(rows);
    if (error) throw new Error(error.message);
  }
  return [...before.filter((r) => r.override), ...rows.map((r) => ({ player_id: r.player_id, points: r.points, override: false }))];
}

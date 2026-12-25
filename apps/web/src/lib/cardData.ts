import type { MatchSide } from '@/lib/scorecardView';
import { maxScoreOf, type MaxScore } from '@/lib/maxScore';
import 'server-only';
import { type HandicapBasis, DEFAULT_QUOTA, DEFAULT_STABLEFORD, type StablefordTable, DEFAULT_TEAM_HCP, teamHandicap, type TeamHcpMethod, type TeamHcpRule, type RyderLineup } from '@hgt/scoring';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleInfo } from '@hgt/scoring';
import { getTeeInfo } from '@/lib/courses';
import { teamPlaying } from '@/lib/teamPlaying';
import { ActionError } from '@/lib/actionResult';
import type { SignRole } from '@/lib/signingCodes';

export type CardRound = { id: string; event_id: string; round_number: number; tee_id: string; kind: 'stroke' | 'match'; /** Rain-shortened (0043): the hole numbers that count; null = every hole. */ holes_counted: number[] | null; play_date: string | null; created_at: string };
export type CardSignature = { role: SignRole; playerId: string; name: string; signedAt: string; /** 0051: handwritten signature, if any. */ ink?: string | null };

export type CardData = {
  round: CardRound;
  event: { name: string; handicapMode: 'gross' | 'net'; matchStrokes: 'full' | 'offLow'; stableford: StablefordTable | null; quota: boolean; clubLimit: number | null; teeLabel: string | null; sides: MatchSide[] | null; allowHalve: boolean; ryder: RyderLineup | null; /** 0046: the maximum score per hole, or null. */ maxScore?: MaxScore };
  /** Sorted by name (team match card: by team, then name). `withdrawn`: WD in the play-in (0007); ignored by completeness and signing. */
  players: { id: string; name: string; playingHandicap: number; withdrawn: boolean }[];
  holes: HoleInfo[];
  /**
   * Gross per player. Index i < holes.length is holes[i]; for match rounds the arrays
   * may run longer: index holes.length + k is extra hole 19 + k.
   */
  scores: Record<string, (number | null)[]>;
  signatures: CardSignature[];
};

const NOT_FOUND = 'not_found';

/** A card's signatures, with the handwritten ink once 0051 is on the database (without it before). */
async function signatureRows(admin: SupabaseClient, groupId: string) {
  const withInk = await admin.from('signatures').select('player_id, role, signed_at, ink').eq('group_id', groupId);
  if (!withInk.error) return withInk;
  return admin.from('signatures').select('player_id, role, signed_at').eq('group_id', groupId);
}

export async function roundOf(admin: SupabaseClient, roundId: string): Promise<CardRound> {
  const { data: round, error } = await admin
    .from('rounds')
    .select('id, event_id, round_number, tee_id, kind, holes_counted, play_date, created_at')
    .eq('id', roundId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!round) throw new ActionError(NOT_FOUND, 'Round not found');
  return round as CardRound;
}

/**
 * A team match card's two sides: the event's teams of the card's players, in team order. Null
 * unless the players make up exactly two teams.
 */
async function matchSides(admin: SupabaseClient, eventId: string, playerIds: string[], anyCount = false): Promise<MatchSide[] | null> {
  if (playerIds.length === 0) return null;
  const { data: tm, error } = await admin.from('team_members').select('team_id, player_id').eq('event_id', eventId).in('player_id', playerIds);
  if (error) throw new Error(error.message);
  const rows = (tm ?? []) as { team_id: string; player_id: string }[];
  const teamIds = [...new Set(rows.map((r) => r.team_id))];
  if (anyCount ? teamIds.length === 0 : teamIds.length !== 2) return null;
  const { data: teams, error: tErr } = await admin.from('teams').select('id, name, sort_order').in('id', teamIds);
  if (tErr) throw new Error(tErr.message);
  return ((teams ?? []) as { id: string; name: string; sort_order: number }[])
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    .map((t) => ({ teamId: t.id, name: t.name, playerIds: rows.filter((r) => r.team_id === t.id).map((r) => r.player_id) }));
}

/** A Ryder Cup tee time's lineup (0028) by Red and Blue, or null if the group is not one. */
async function ryderLineupOf(admin: SupabaseClient, groupId: string, first: 'red' | 'blue'): Promise<RyderLineup | null> {
  const { data, error } = await admin.from('ryder_lineups').select('first_a, first_b, second_a, second_b').eq('group_id', groupId).maybeSingle();
  if (error) throw new Error(error.message);
  const r = data as { first_a: string | null; first_b: string | null; second_a: string | null; second_b: string | null } | null;
  if (!r?.first_a || !r.first_b || !r.second_a || !r.second_b) return null;
  const firstPair: [string, string] = [r.first_a, r.first_b];
  const secondPair: [string, string] = [r.second_a, r.second_b];
  const red = first === 'red' ? firstPair : secondPair;
  const blue = first === 'red' ? secondPair : firstPair;
  // Singles: first_a v second_a, first_b v second_b, written as (Red, Blue).
  const pair = (x: string, y: string): [string, string] => (first === 'red' ? [x, y] : [y, x]);
  return { red, blue, singles: [pair(r.first_a, r.second_a), pair(r.first_b, r.second_b)] };
}

/** Whether the group is a pod (round-robin) match card: halves stand, no extra holes. */
async function isPodCard(admin: SupabaseClient, groupId: string): Promise<boolean> {
  const { data, error } = await admin.from('pod_matches').select('id').eq('group_id', groupId).maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

/** "White tees · Cherokee Ridge" for the scorecard header (null if the tee is gone). */
async function teeLabel(admin: SupabaseClient, teeId: string): Promise<string | null> {
  const { data } = await admin.from('tees').select('name, courses(name)').eq('id', teeId).maybeSingle();
  if (!data) return null;
  const course = (data.courses as unknown as { name: string } | null)?.name;
  return [data.name ? `${data.name} tees` : null, course].filter(Boolean).join(' · ') || null;
}

/** Everything a scorecard shows, read with the service-role client. */
export async function loadCard(admin: SupabaseClient, group: { id: string; round_id: string }): Promise<CardData> {
  const round = await roundOf(admin, group.round_id);
  const [{ data: event, error: eventError }, { data: members, error: memberError }, tee, { data: rows, error: scoreError }, { data: sigs, error: sigError }] =
    await Promise.all([
      admin.from('events').select('name, format, handicap_mode, match_strokes, scoring, stableford_points, club_limit, team_match, team_hcp_method, team_hcp_pct1, team_hcp_pct2, allowance_pct, handicap_basis, rc_first_pick, max_score_kind, max_score_value').eq('id', round.event_id).maybeSingle(),
      admin.from('group_players').select('player_id, playing_handicap, index_snapshot, withdrawn').eq('group_id', group.id),
      getTeeInfo(round.tee_id, admin),
      admin.from('scores').select('player_id, hole, gross').eq('group_id', group.id),
      signatureRows(admin, group.id),
    ]);
  if (eventError) throw new Error(eventError.message);
  if (memberError) throw new Error(memberError.message);
  if (scoreError) throw new Error(scoreError.message);
  if (sigError) throw new Error(sigError.message);
  if (!event) throw new ActionError(NOT_FOUND, 'Event not found');
  const ev = event as { name: string; format: string | null; handicap_mode: 'gross' | 'net' | null; match_strokes: 'full' | 'offLow'; scoring: string | null; stableford_points: StablefordTable | null; club_limit: number | null; team_match: string | null; team_hcp_method: TeamHcpMethod | null; team_hcp_pct1: number | null; team_hcp_pct2: number | null; allowance_pct: number | null; handicap_basis: HandicapBasis | null; rc_first_pick: string | null; max_score_kind?: string | null; max_score_value?: number | null };

  const memberList = (members ?? []) as { player_id: string; playing_handicap: number | null; index_snapshot: number | string | null; withdrawn?: boolean | null }[];
  const sigList = (sigs ?? []) as { player_id: string; role: SignRole; signed_at: string }[];
  const ids = [...new Set([...memberList.map((m) => m.player_id), ...sigList.map((s) => s.player_id)])];
  const { data: people, error: peopleError } = ids.length
    ? await admin.from('players').select('id, name').in('id', ids)
    : { data: [], error: null };
  if (peopleError) throw new Error(peopleError.message);
  const nameOf = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const players = memberList
    .map((m) => ({
      id: m.player_id,
      name: nameOf.get(m.player_id) ?? 'Player',
      playingHandicap: m.playing_handicap ?? 0,
      withdrawn: m.withdrawn === true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // Ryder Cup tee time: Red's pair, then Blue's.
  const ryder = ev.format === 'ryder_cup' ? await ryderLineupOf(admin, group.id, ev.rc_first_pick === 'blue' ? 'blue' : 'red') : null;
  if (ryder) {
    const order = [...ryder.red, ...ryder.blue];
    players.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }
  // Team match card: each team's players together, in team order (then by name).
  let sides = ev.format === 'match_play' && ev.team_match && round.kind === 'match' ? await matchSides(admin, round.event_id, memberList.map((m) => m.player_id)) : null;
  // Member/guest scramble or alternate shot (0056/0057): one score per team on the stroke card. Read on its own so
  // cards still load before those updates are on the database.
  let oneBallFormat: 'scramble' | 'alt_shot' | null = ev.format === 'match_play' && (ev.team_match === 'scramble' || ev.team_match === 'alt_shot') ? ev.team_match : null;
  if (!sides && ev.format === 'stroke' && ev.scoring === 'best_ball' && round.kind === 'stroke') {
    const { data: mg } = await admin.from('events').select('mg_match_holes, mg_format').eq('id', round.event_id).maybeSingle();
    if (mg?.mg_match_holes && (mg.mg_format === 'scramble' || mg.mg_format === 'alt_shot')) {
      oneBallFormat = mg.mg_format;
      sides = await matchSides(admin, round.event_id, memberList.map((m) => m.player_id), true);
    }
  }
  if (sides) {
    const sideOf = (id: string) => sides.findIndex((s) => s.playerIds.includes(id));
    players.sort((a, b) => sideOf(a.id) - sideOf(b.id));
    // Within a side, card order (by name): the first player's row holds a one-ball team's score.
    const pos = new Map(players.map((p, i) => [p.id, i]));
    for (const s of sides) s.playerIds.sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
    if (oneBallFormat) {
      const rule: TeamHcpRule = ev.team_hcp_method
        ? { method: ev.team_hcp_method, pct1: ev.team_hcp_pct1 ?? 0, pct2: ev.team_hcp_pct2 ?? 0 }
        : DEFAULT_TEAM_HCP[oneBallFormat];
      const playingOf = new Map(memberList.map((m) => [m.player_id, teamPlaying({ playing: m.playing_handicap ?? 0, index: m.index_snapshot }, round, ev, tee)]));
      for (const s of sides) s.teamHandicap = teamHandicap(rule, s.playerIds.map((id) => playingOf.get(id) ?? 0));
    }
  }

  const indexOf = new Map(tee.holes.map((h, i) => [h.number, i]));
  const slot = (hole: number) =>
    hole > 18 ? (round.kind === 'match' ? tee.holes.length + (hole - 19) : undefined) : indexOf.get(hole);
  const list = (rows ?? []) as { player_id: string; hole: number; gross: number | null }[];
  const length = Math.max(tee.holes.length, ...list.map((r) => (slot(r.hole) ?? -1) + 1));
  const scores: Record<string, (number | null)[]> = {};
  for (const p of players) scores[p.id] = Array<number | null>(length).fill(null);
  for (const r of list) {
    const i = slot(r.hole);
    if (i !== undefined && scores[r.player_id]) scores[r.player_id]![i] = r.gross;
  }

  const signatures = sigList
    .map((s) => ({ role: s.role, playerId: s.player_id, name: nameOf.get(s.player_id) ?? 'Player', signedAt: s.signed_at, ink: (s as { ink?: string | null }).ink ?? null }))
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'scorer' ? -1 : 1));

  return {
    round,
    event: {
      name: ev.name,
      handicapMode: ev.handicap_mode ?? 'net',
      matchStrokes: ev.match_strokes,
      stableford:
        ev.format === 'match_play' || (ev.scoring !== 'stableford' && ev.scoring !== 'quota' && ev.scoring !== 'shamble')
          ? null
          : (ev.stableford_points ?? (ev.scoring === 'quota' ? DEFAULT_QUOTA : DEFAULT_STABLEFORD)),
      quota: ev.format !== 'match_play' && ev.scoring === 'quota',
      clubLimit: ev.club_limit ?? null,
      maxScore: maxScoreOf(ev.max_score_kind, ev.max_score_value),
      teeLabel: await teeLabel(admin, round.tee_id),
      sides,
      allowHalve: round.kind === 'match' && (await isPodCard(admin, group.id)),
      ryder,
    },
    players,
    holes: tee.holes,
    scores,
    signatures,
  };
}

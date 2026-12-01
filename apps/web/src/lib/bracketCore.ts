import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { recordWinner, type Bracket, type BracketMatch } from '@hgt/scoring';
import { ActionError } from '@/lib/actionResult';
import { loadCard } from '@/lib/cardData';
import { liveMatch } from '@/lib/scorecardView';
import { SG } from '@/lib/signingCodes';
import { noteMatchWon } from '@/lib/followNotes';
import { BR, clearWinner, nextMatchOf, parseState, resultLabel, type BracketState } from '@/lib/bracketState';

/**
 * Bracket reads and writes with the service-role client, shared by the bracket actions and
 * the signing actions (auto-finalize on lock, the reopen guard). Callers do the auth checks.
 */

export type MatchEvent = {
  id: string;
  name: string;
  format: string | null;
  status: string;
  handicap_mode: 'gross' | 'net' | null;
  allowance_pct: number;
  handicap_basis: 'index' | 'course';
  match_strokes: 'full' | 'offLow';
  /** Team match play (0021): 'best_ball' | 'scramble' | 'alt_shot'; null = individual. */
  team_match?: string | null;
  /** 'single' (play-in, then bracket) or 'pods' (round robin, then knockout). */
  bracket_type?: string | null;
  pod_advance?: number | null;
};
export type BracketRow = { id: string; event_id: string; size: number; rounds: number; version: number; state: BracketState };
export type BracketMatchRow = {
  id: string;
  bracket_id: string;
  match_key: string;
  round: number;
  deadline: string | null;
  group_id: string | null;
  result: string | null;
  forfeit: boolean;
};

export const BM_COLS = 'id, bracket_id, match_key, round, deadline, group_id, result, forfeit';

export async function loadMatchEvent(admin: SupabaseClient, eventId: string): Promise<MatchEvent> {
  const { data, error } = await admin
    .from('events')
    .select('id, name, format, status, handicap_mode, allowance_pct, handicap_basis, match_strokes, team_match, bracket_type, pod_advance')
    .eq('id', eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(BR.notFound, 'Event not found');
  const ev = data as MatchEvent;
  if (ev.format !== 'match_play') throw new ActionError(BR.notMatchPlay, 'This is not a match-play event');
  return ev;
}

export function requireInProgress(ev: MatchEvent): void {
  if (ev.status !== 'in_progress') throw new ActionError(BR.wrongStatus, 'The event is not in progress');
}

export async function findBracket(admin: SupabaseClient, eventId: string): Promise<BracketRow | null> {
  const { data, error } = await admin
    .from('brackets')
    .select('id, event_id, size, rounds, version, state')
    .eq('event_id', eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as Omit<BracketRow, 'state' | 'version'> & { state: unknown; version: number | null };
  return { ...row, version: row.version ?? 0, state: parseState(row.state) };
}

/** The drawn bracket of an event, or a 'play_in_open' / 'not_drawn' failure. */
export async function drawnBracket(admin: SupabaseClient, eventId: string): Promise<BracketRow & { bracket: Bracket }> {
  const row = await findBracket(admin, eventId);
  if (!row) throw new ActionError(BR.playInOpen, 'The play-in has not been closed yet');
  if (!row.state.bracket) throw new ActionError(BR.notDrawn, 'The bracket has not been drawn yet');
  return { ...row, bracket: row.state.bracket };
}

export function matchIn(bracket: Bracket, key: string): BracketMatch {
  const m = bracket.matches.find((x) => x.id === key);
  if (!m) throw new ActionError(BR.unknownMatch, `No match ${key} in this bracket`);
  return m;
}

export async function matchRow(admin: SupabaseClient, bracketId: string, key: string): Promise<BracketMatchRow> {
  const { data, error } = await admin.from('bracket_matches').select(BM_COLS).eq('bracket_id', bracketId).eq('match_key', key).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(BR.unknownMatch, `No match ${key} in this bracket`);
  return data as BracketMatchRow;
}

/** Write brackets.state only if nobody else wrote it since `row` was read (brackets.version, 0007). */
export async function saveState(admin: SupabaseClient, row: BracketRow, state: BracketState): Promise<void> {
  const { data, error } = await admin
    .from('brackets')
    .update({ state, version: row.version + 1 })
    .eq('id', row.id)
    .eq('version', row.version)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(BR.conflict, 'The bracket changed while saving; reload and try again');
}

/**
 * Read-modify-write of the drawn bracket, retried on a version conflict (another result
 * written at the same moment) with a fresh read each time. `mutate` sees the fresh bracket
 * and may throw (e.g. already decided); returning null writes nothing.
 */
export async function updateBracket(
  admin: SupabaseClient,
  eventId: string,
  mutate: (bracket: Bracket, row: BracketRow) => Bracket | null,
  tries = 3,
): Promise<BracketRow & { bracket: Bracket }> {
  for (let attempt = 1; ; attempt++) {
    const row = await drawnBracket(admin, eventId);
    const next = mutate(row.bracket, row);
    if (next === null) return row;
    try {
      await saveState(admin, row, { ...row.state, bracket: next });
      return { ...row, version: row.version + 1, bracket: next };
    } catch (e) {
      if (!(e instanceof ActionError && e.code === BR.conflict) || attempt >= tries) throw e;
    }
  }
}

export async function audit(admin: SupabaseClient, actor: string | null, entity: string, entityId: string, before: unknown, after: unknown) {
  const { error } = await admin.from('audit_log').insert({ actor_player_id: actor, entity, entity_id: entityId, before, after });
  if (error) throw new Error(error.message);
}

/**
 * Record the winner of a match from its signed card: matchStatus (via liveMatch: the
 * event's match_strokes, extra holes allowed, hole n > 18 played as tee hole ((n-1)%18)+1)
 * must be finished with a winner. The result label is written to bracket_matches first, then
 * the winner advances (recordWinner; retried on a concurrent bracket write), so a recorded
 * winner never has a null result; a result without a winner is fixed by running this again.
 * Refuses a match that already has a winner, except to repair a missing result.
 */
export async function finalizeMatchCore(
  admin: SupabaseClient,
  eventId: string,
  matchKey: string,
  actor: string | null,
): Promise<{ winnerId: string; result: string }> {
  const b = await drawnBracket(admin, eventId);
  const m = matchIn(b.bracket, matchKey);
  const bm = await matchRow(admin, b.id, matchKey);
  if (m.winner && (bm.result !== null || bm.forfeit)) throw new ActionError(BR.alreadyDecided, 'This match already has a winner');
  if (!bm.group_id) throw new ActionError(BR.noCard, 'This match has no scorecard yet');
  const { data: group, error } = await admin
    .from('groups')
    .select('id, round_id, start_hole, locked, signed_at')
    .eq('id', bm.group_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!group) throw new ActionError(BR.noCard, 'This match has no scorecard yet');
  const g = group as { id: string; round_id: string; start_hole: number; locked: boolean; signed_at: string | null };
  if (!g.locked) throw new ActionError(BR.cardUnsigned, 'Both players must sign the match card first');

  const card = await loadCard(admin, g);
  const live = liveMatch({ players: card.players, holes: card.holes, startHole: g.start_hole, matchStrokes: card.event.matchStrokes, sides: card.event.sides }, card.scores);
  if (!live || !live.state.finished || (live.state.winner !== 'A' && live.state.winner !== 'B')) {
    throw new ActionError(BR.undecided, 'The signed card does not decide the match');
  }
  // Team match: the winner is the winning side's team (the bracket's entrant).
  const sides = card.event.sides;
  const winnerId = sides && sides.length === 2 ? sides[live.state.winner === 'A' ? 0 : 1]!.teamId : card.players[live.state.winner === 'A' ? 0 : 1]!.id;
  if (winnerId !== m.a && winnerId !== m.b) throw new ActionError(BR.notInMatch, 'The card’s players are not this match’s players');
  if (m.winner && m.winner !== winnerId) throw new ActionError(BR.alreadyDecided, 'This match already has a winner');
  const result = resultLabel(live.state);

  const { error: bmError } = await admin.from('bracket_matches').update({ result, forfeit: false }).eq('id', bm.id);
  if (bmError) throw new Error(bmError.message);
  if (!m.winner) {
    try {
      await updateBracket(admin, eventId, (fresh) => {
        const cur = matchIn(fresh, matchKey);
        if (cur.winner === winnerId) return null; // recorded concurrently
        if (cur.winner) throw new ActionError(BR.alreadyDecided, 'This match already has a winner');
        return recordWinner(fresh, matchKey, winnerId);
      });
    } catch (e) {
      // Put the result back so the row matches the bracket (no winner); finalizing again retries.
      await admin.from('bracket_matches').update({ result: bm.result, forfeit: bm.forfeit }).eq('id', bm.id);
      throw e;
    }
  }
  await audit(admin, actor, 'bracket_match', bm.id, { winner: m.winner, result: bm.result }, { action: m.winner ? 'finalize_repair' : 'finalize', match_key: matchKey, winner: winnerId, result });
  await noteMatchWon(admin, eventId, winnerId, result, `match:${bm.id}`);
  return { winnerId, result };
}

/** The bracket match a group is the card of, with its event, or null. */
async function matchOfGroup(admin: SupabaseClient, groupId: string): Promise<{ bm: BracketMatchRow; eventId: string } | null> {
  const { data, error } = await admin.from('bracket_matches').select(BM_COLS).eq('group_id', groupId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const bm = data as BracketMatchRow;
  const { data: br, error: brError } = await admin.from('brackets').select('event_id').eq('id', bm.bracket_id).maybeSingle();
  if (brError) throw new Error(brError.message);
  if (!br) return null;
  return { bm, eventId: (br as { event_id: string }).event_id };
}

/**
 * After a card locks: if it is a bracket match card, record the winner. Best effort: any
 * failure (already decided, undecided card, DB error) is swallowed, so a signature never
 * fails because of the bracket; finalizeMatch can be run again from the bracket pages.
 */
export async function finalizeForGroup(admin: SupabaseClient, groupId: string, actor: string | null): Promise<void> {
  try {
    if (await finalizePodCard(admin, groupId, actor)) return;
    const hit = await matchOfGroup(admin, groupId);
    if (!hit) return;
    await finalizeMatchCore(admin, hit.eventId, hit.bm.match_key, actor);
  } catch {
    // ignored on purpose (see above)
  }
}

type PodMatchRow = { id: string; event_id: string; player_a: string; player_b: string; winner: string | null; halved: boolean; score: string | null };

async function podMatchOfGroup(admin: SupabaseClient, groupId: string): Promise<PodMatchRow | null> {
  const { data, error } = await admin.from('pod_matches').select('id, event_id, player_a, player_b, winner, halved, score').eq('group_id', groupId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PodMatchRow | null) ?? null;
}

/**
 * A signed pod match card: write the result (winner and "3&2" / "1 UP", or halved) to its pod
 * match. Returns false when the group is not a pod card. Throws when the card does not decide it.
 */
export async function finalizePodCard(admin: SupabaseClient, groupId: string, actor: string | null): Promise<boolean> {
  const pm = await podMatchOfGroup(admin, groupId);
  if (!pm) return false;
  const { data: group, error } = await admin.from('groups').select('id, round_id, start_hole, locked').eq('id', groupId).maybeSingle();
  if (error) throw new Error(error.message);
  const g = group as { id: string; round_id: string; start_hole: number; locked: boolean } | null;
  if (!g?.locked) throw new ActionError(BR.cardUnsigned, 'Both players must sign the match card first');
  const card = await loadCard(admin, g);
  const live = liveMatch({ players: card.players, holes: card.holes, startHole: g.start_hole, matchStrokes: card.event.matchStrokes, allowHalve: true }, card.scores);
  if (!live || !live.state.finished || !live.state.winner) throw new ActionError(BR.undecided, 'The signed card does not decide the match');
  const halved = live.state.winner === 'halved';
  const winner = halved ? null : card.players[live.state.winner === 'A' ? 0 : 1]!.id;
  if (winner && winner !== pm.player_a && winner !== pm.player_b) throw new ActionError(BR.notInMatch, 'The card’s players are not this match’s players');
  const next = { winner, halved, score: halved ? null : resultLabel(live.state) };
  const { error: uErr } = await admin.from('pod_matches').update(next).eq('id', pm.id);
  if (uErr) throw new Error(uErr.message);
  await audit(admin, actor, 'pod_match', pm.id, { winner: pm.winner, halved: pm.halved, score: pm.score }, { action: 'finalize', ...next });
  if (winner) await noteMatchWon(admin, pm.event_id, winner, next.score ?? '', `pod:${pm.id}`);
  return true;
}

/**
 * Whether a group is the card of a bracket match decided from that card (winner or result
 * recorded, not a forfeit). Its scores then change only by reopening the card.
 */
export async function cardDecidesMatch(admin: SupabaseClient, groupId: string): Promise<boolean> {
  const pm = await podMatchOfGroup(admin, groupId);
  if (pm) return pm.halved || pm.winner !== null;
  const hit = await matchOfGroup(admin, groupId);
  if (!hit || hit.bm.forfeit) return false;
  if (hit.bm.result !== null) return true;
  const b = await findBracket(admin, hit.eventId);
  return !!b?.state.bracket?.matches.find((x) => x.id === hit.bm.match_key)?.winner;
}

/**
 * Run BEFORE reopening a card. Not a bracket match card, a forfeit, or nothing recorded from
 * it: nothing to do. A winner already in a next match that has started (has a card or a
 * winner) refuses the reopen ('next_match_started'). Otherwise clears the winner (taking
 * them back out of the next match; retried on a concurrent bracket write) and the result,
 * with an audit row. Clearing first means a failure leaves a locked card that can simply be
 * finalized again, never an unlocked card with a stale winner.
 */
export async function clearBracketForReopen(admin: SupabaseClient, groupId: string, actor: string): Promise<void> {
  const pm = await podMatchOfGroup(admin, groupId);
  if (pm) {
    // A pod result can change only until the knockout is drawn from the pods.
    if (pm.winner === null && !pm.halved) return;
    if (await findBracket(admin, pm.event_id)) throw new ActionError(SG.nextMatchStarted, 'The knockout is drawn from the pods; this pod result can no longer change');
    const { error } = await admin.from('pod_matches').update({ winner: null, halved: false, score: null }).eq('id', pm.id);
    if (error) throw new Error(error.message);
    await audit(admin, actor, 'pod_match', pm.id, { winner: pm.winner, halved: pm.halved, score: pm.score }, { action: 'reopen_clear' });
    return;
  }
  const hit = await matchOfGroup(admin, groupId);
  if (!hit || hit.bm.forfeit) return;
  const b = await findBracket(admin, hit.eventId);
  if (!b?.state.bracket) return;
  const key = hit.bm.match_key;
  const m = b.state.bracket.matches.find((x) => x.id === key);
  if (!m || (!m.winner && hit.bm.result === null)) return;
  const started = new ActionError(SG.nextMatchStarted, 'The winner already plays the next match; reopen that match first');
  const nextOfM = m.winner ? nextMatchOf(b.state.bracket, m) : null;
  if (nextOfM && (nextOfM.winner || (await matchRow(admin, b.id, nextOfM.id)).group_id)) throw started;
  let prior: string | null = null;
  await updateBracket(admin, hit.eventId, (fresh) => {
    const cur = matchIn(fresh, key);
    prior = cur.winner;
    if (!cur.winner) return null;
    if (nextMatchOf(fresh, cur)?.winner) throw started;
    return clearWinner(fresh, key);
  });
  const { error } = await admin.from('bracket_matches').update({ result: null }).eq('id', hit.bm.id);
  if (error) throw new Error(error.message);
  await audit(admin, actor, 'bracket_match', hit.bm.id, { winner: prior, result: hit.bm.result }, { action: 'reopen_clear', match_key: key, winner: null, result: null });
}

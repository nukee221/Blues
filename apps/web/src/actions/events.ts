'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { eventSchema, type EventInput, type EventParsed } from '@/lib/eventSchema';
import { loadEventRounds, RESULTS_STATUSES, type RoundRow } from '@/lib/editLocks';
import { EVENT_STATUSES, type EventStatus } from '@/lib/eventStatus';
import { transitionEventStatus } from '@/lib/eventTransition';
import { eventCopy, type CopyRound, type CopySource } from '@/lib/eventCopy';
import { notifyPromotions } from '@/lib/waitlist';

type EventRow = {
  id: string;
  season_id: string;
  name: string;
  event_type: string;
  format: string | null;
  status: string;
  handicap_mode: string | null;
  allowance_pct: number;
  handicap_basis: string;
  match_strokes: string;
  scoring: string;
  stableford_points: unknown;
  scores_per_hole: number;
  team_points: string;
  club_limit: number | null;
  max_score_kind: string | null;
  max_score_value: number | null;
  team_match: string | null;
  team_hcp_method: string | null;
  team_hcp_pct1: number | null;
  team_hcp_pct2: number | null;
  bracket_type: string;
  pod_advance: number | null;
  field_limit: number | null;
  team_size: number | null;
  partner_choice: boolean;
  rc_red_captain: string | null;
  rc_blue_captain: string | null;
  rc_first_pick: string | null;
  rc_points_per_point: number | string | null;
  rc_winner_bonus: number | string | null;
  registration_deadline: string | null;
};
const EVENT_COLS =
  'id, season_id, name, event_type, format, status, handicap_mode, allowance_pct, handicap_basis, match_strokes, scoring, stableford_points, scores_per_hole, team_points, club_limit, max_score_kind, max_score_value, team_match, team_hcp_method, team_hcp_pct1, team_hcp_pct2, bracket_type, pod_advance, field_limit, team_size, partner_choice, rc_red_captain, rc_blue_captain, rc_first_pick, rc_points_per_point, rc_winner_bonus, registration_deadline';

const effectiveKind = (format: string, roundNumber: number, kind: 'stroke' | 'match') =>
  format === 'match_play' && roundNumber === 1 ? 'stroke' : kind;

/** What an audit row records of an event and its rounds. */
function snapshot(ev: Omit<EventRow, 'id' | 'status'>, rounds: Omit<RoundRow, 'id'>[]) {
  return {
    season_id: ev.season_id,
    name: ev.name,
    event_type: ev.event_type,
    format: ev.format,
    handicap_mode: ev.handicap_mode,
    allowance_pct: ev.allowance_pct,
    handicap_basis: ev.handicap_basis,
    match_strokes: ev.match_strokes,
    scoring: ev.scoring,
    stableford_points: ev.stableford_points,
    scores_per_hole: ev.scores_per_hole,
    team_points: ev.team_points,
    club_limit: ev.club_limit,
    max_score: [ev.max_score_kind, ev.max_score_value],
    team_match: ev.team_match,
    team_hcp: [ev.team_hcp_method, ev.team_hcp_pct1, ev.team_hcp_pct2],
    bracket_type: ev.bracket_type,
    pod_advance: ev.pod_advance,
    field_limit: ev.field_limit,
    team_size: ev.team_size,
    partner_choice: ev.partner_choice,
    ryder_cup: [ev.rc_red_captain, ev.rc_blue_captain, ev.rc_first_pick, ev.rc_points_per_point, ev.rc_winner_bonus],
    registration_deadline: ev.registration_deadline,
    rounds: [...rounds]
      .sort((a, b) => a.round_number - b.round_number)
      .map((r) => ({ round_number: r.round_number, tee_id: r.tee_id, play_date: r.play_date, kind: r.kind })),
  };
}

/**
 * The results-affecting fields that differ from what is stored, as labels. Stored nulls compare
 * as the form shows them (format null = stroke, mode null = net).
 */
function resultsChanges(current: EventRow, rounds: RoundRow[], e: EventParsed): string[] {
  const out: string[] = [];
  if (current.season_id !== e.seasonId) out.push('season');
  if (current.event_type !== e.eventType) out.push('event type');
  if ((current.format === 'match_play' || current.format === 'ryder_cup' ? current.format : 'stroke') !== e.format) out.push('format');
  if (JSON.stringify([current.rc_red_captain, current.rc_blue_captain, current.rc_first_pick, current.rc_points_per_point == null ? null : Number(current.rc_points_per_point), current.rc_winner_bonus == null ? null : Number(current.rc_winner_bonus)]) !== JSON.stringify(e.format === 'ryder_cup' && e.ryderCup ? [e.ryderCup.redCaptain, e.ryderCup.blueCaptain, e.ryderCup.firstPick, e.ryderCup.pointsPerPoint, e.ryderCup.winnerBonus] : [null, null, null, null, null])) out.push('Ryder Cup settings');
  if ((current.handicap_mode === 'gross' ? 'gross' : 'net') !== e.handicapMode) out.push('handicap mode');
  if (current.allowance_pct !== e.allowancePct) out.push('allowance');
  if (current.handicap_basis !== e.handicapBasis) out.push('handicap basis');
  if (current.match_strokes !== e.matchStrokes) out.push('match strokes');
  const scoring = e.format === 'match_play' ? 'strokes' : e.scoring;
  if ((current.scoring ?? 'strokes') !== scoring) out.push('scoring');
  if (JSON.stringify(current.stableford_points ?? null) !== JSON.stringify(scoring === 'stableford' || scoring === 'quota' || scoring === 'shamble' ? e.stablefordPoints : null)) out.push('Stableford points');
  if ((scoring === 'best_ball' || scoring === 'shamble') && (current.scores_per_hole ?? 1) !== e.scoresPerHole) out.push('scores per hole');
  if ((current.team_points ?? 'average') !== e.teamPoints) out.push('team season points');
  if (JSON.stringify([current.max_score_kind ?? null, current.max_score_value ?? null]) !== JSON.stringify(e.maxScore ? [e.maxScore.kind, e.maxScore.value] : [null, null])) out.push('max score');
  if ((current.team_match ?? null) !== (e.format === 'match_play' ? e.teamMatch : null)) out.push('teams or individual');
  if ((current.bracket_type ?? 'single') !== (e.format === 'match_play' && !e.teamMatch ? e.bracketType : 'single')) out.push('bracket type');
  if ((current.pod_advance ?? null) !== (e.format === 'match_play' && !e.teamMatch && e.bracketType === 'pods' ? e.podAdvance : null)) out.push('players advancing');
  {
    const rule = e.format === 'match_play' && (e.teamMatch === 'scramble' || e.teamMatch === 'alt_shot') ? e.teamHcp : null;
    if (JSON.stringify([current.team_hcp_method ?? null, current.team_hcp_pct1 ?? null, current.team_hcp_pct2 ?? null]) !== JSON.stringify([rule?.method ?? null, rule?.pct1 ?? null, rule?.pct2 ?? null])) out.push('team handicap');
  }
  for (const r of e.rounds) {
    const prev = rounds.find((x) => x.round_number === r.roundNumber);
    if (!prev) continue; // a new round has no results yet
    if (prev.tee_id !== r.teeId) out.push(`round ${r.roundNumber} tee`);
    if (prev.kind !== effectiveKind(e.format, r.roundNumber, r.kind)) out.push(`round ${r.roundNumber} kind`);
  }
  return out;
}

/**
 * Create or update an event (always starts as draft) and upsert its rounds by (event, round number).
 * A match-play event's round 1 is always the stroke-play play-in.
 *
 * Every field stays editable in every status (mistakes are found late). A save of a non-draft
 * event is audited with before/after. When the event is in_progress or final and a
 * results-affecting field changed (handicap mode, allowance, basis, match strokes, format,
 * event type, season, a round's tee or kind), the save needs `confirmResultsChange: true`; without it
 * the result is 'needs_confirm' (listing the fields) and nothing is written. A round the form
 * removed or renumbered is deleted when it has no groups; with groups the save is refused
 * ('round_has_groups') before any write.
 */
export async function saveEvent(input: EventInput): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const e = eventSchema.parse(input); // validate before any DB call
    const admin = createAdminClient();

    const fields = {
      season_id: e.seasonId,
      name: e.name,
      event_type: e.eventType,
      format: e.format,
      handicap_mode: e.handicapMode,
      allowance_pct: e.allowancePct,
      handicap_basis: e.handicapBasis,
      match_strokes: e.matchStrokes,
      scoring: e.format === 'match_play' ? 'strokes' : e.scoring,
      stableford_points: e.format !== 'match_play' && (e.scoring === 'stableford' || e.scoring === 'quota' || e.scoring === 'shamble') ? e.stablefordPoints : null,
      scores_per_hole: e.scoresPerHole,
      team_points: e.teamPoints,
      club_limit: e.clubLimit,
      max_score_kind: e.maxScore?.kind ?? null,
      max_score_value: e.maxScore?.value ?? null,
      field_limit: e.fieldLimit,
      team_size: e.teamSize,
      partner_choice: e.teamSize != null && e.partnerChoice,
      ...(() => {
        const rc = e.format === 'ryder_cup' ? e.ryderCup : null;
        return {
          rc_red_captain: rc?.redCaptain ?? null,
          rc_blue_captain: rc?.blueCaptain ?? null,
          rc_first_pick: rc?.firstPick ?? null,
          rc_points_per_point: rc?.pointsPerPoint ?? null,
          rc_winner_bonus: rc?.winnerBonus ?? null,
        };
      })(),
      team_match: e.format === 'match_play' ? e.teamMatch : null,
      bracket_type: e.format === 'match_play' && !e.teamMatch ? e.bracketType : 'single',
      pod_advance: e.format === 'match_play' && !e.teamMatch && e.bracketType === 'pods' ? e.podAdvance : null,
      ...(() => {
        const rule = e.format === 'match_play' && (e.teamMatch === 'scramble' || e.teamMatch === 'alt_shot') ? e.teamHcp : null;
        return { team_hcp_method: rule?.method ?? null, team_hcp_pct1: rule?.pct1 ?? null, team_hcp_pct2: rule?.pct2 ?? null };
      })(),
      registration_deadline: e.registrationDeadline,
    };
    const roundRows = (eventId: string) =>
      e.rounds.map((r) => ({
        event_id: eventId,
        round_number: r.roundNumber,
        tee_id: r.teeId,
        play_date: r.playDate,
        kind: effectiveKind(e.format, r.roundNumber, r.kind),
      }));

    if (!e.id) {
      const { data, error } = await admin.from('events').insert(fields).select('id').single();
      if (error || !data) throw new Error(error?.message ?? 'Could not create event');
      const eventId = data.id as string;
      const { error: rErr } = await admin.from('rounds').upsert(roundRows(eventId), { onConflict: 'event_id,round_number' });
      if (rErr) throw new Error(rErr.message);
      return { id: eventId };
    }

    const eventId = e.id;
    const { data: cur, error: readErr } = await admin.from('events').select(EVENT_COLS).eq('id', eventId).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!cur) throw new ActionError(ACT.notFound, 'Event not found');
    const current = cur as EventRow;
    const rounds = await loadEventRounds(admin, eventId);

    // Rounds the form no longer has (removed or renumbered): empty ones are deleted below, but one with
    // groups is refused up front, before any write, so a round with a tee sheet is never orphaned.
    const keptNumbers = new Set(e.rounds.map((r) => r.roundNumber));
    const removed = rounds.filter((r) => !keptNumbers.has(r.round_number));
    if (removed.length) {
      const { data: grouped, error: gErr } = await admin
        .from('groups')
        .select('id, round_id')
        .in('round_id', removed.map((r) => r.id));
      if (gErr) throw new Error(gErr.message);
      const withGroups = removed.filter((r) => ((grouped ?? []) as { round_id: string }[]).some((g) => g.round_id === r.id));
      if (withGroups.length) {
        throw new ActionError(
          ACT.roundHasGroups,
          `Round ${withGroups.map((r) => r.round_number).join(', ')} already has groups, so it cannot be removed or renumbered. Remove its groups first.`,
          withGroups.map((r) => String(r.round_number)),
        );
      }
    }

    const changed = resultsChanges(current, rounds, e);
    // The max score (0046) is applied as scores go in: set or change it before the first score, not after.
    if (changed.includes('max score') && rounds.length) {
      const { data: gs } = await admin.from('groups').select('id').in('round_id', rounds.map((r) => r.id));
      const gids = ((gs ?? []) as { id: string }[]).map((g) => g.id);
      const { count } = gids.length ? await admin.from('scores').select('id', { count: 'exact', head: true }).in('group_id', gids) : { count: 0 };
      if ((count ?? 0) > 0) throw new ActionError(ACT.invalid, 'Scores are already in for this event: the max score per hole can only be set or changed before the first score');
    }
    const live = (RESULTS_STATUSES as readonly string[]).includes(current.status);
    if (live && changed.length && e.confirmResultsChange !== true) {
      throw new ActionError(
        ACT.needsConfirm,
        `This changes results already recorded for this event (${changed.join(', ')}). Confirm to save.`,
        changed,
      );
    }

    // Conditional on the status read, so a concurrent start/finalize cannot slip past the check.
    const { data: updated, error } = await admin
      .from('events')
      .update(fields)
      .eq('id', eventId)
      .eq('status', current.status)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) throw new ActionError(ACT.statusConflict, 'Event status changed concurrently; reload and retry');

    if (removed.length) {
      const { error: dErr } = await admin.from('rounds').delete().in('id', removed.map((r) => r.id));
      if (dErr) throw new Error(dErr.message);
    }
    const { error: rErr } = await admin.from('rounds').upsert(roundRows(eventId), { onConflict: 'event_id,round_number' });
    if (rErr) throw new Error(rErr.message);

    if (current.status !== 'draft') {
      const afterRounds = rounds.filter((prev) => keptNumbers.has(prev.round_number)).map((prev) => {
        const r = e.rounds.find((x) => x.roundNumber === prev.round_number);
        if (!r) return prev;
        return { ...prev, tee_id: r.teeId, play_date: r.playDate, kind: effectiveKind(e.format, r.roundNumber, r.kind) };
      });
      for (const r of roundRows(eventId)) {
        if (!afterRounds.some((x) => x.round_number === r.round_number)) afterRounds.push({ id: '', ...r });
      }
      const { error: aErr } = await admin.from('audit_log').insert({
        actor_player_id: player.id,
        entity: 'event',
        entity_id: eventId,
        before: { ...snapshot(current, rounds), status: current.status },
        after: {
          ...snapshot({ ...current, ...fields }, afterRounds),
          status: current.status,
          action: 'save_event',
          results_changed: changed,
          confirmed_results_change: live && changed.length > 0,
        },
      });
      if (aErr) throw new Error(aErr.message);
    }
    // A higher field limit may have moved waitlisted players up (0024): tell them.
    await notifyPromotions(admin, eventId);
    return { id: eventId };
  });
}

/**
 * Move an event through its lifecycle; only allowed transitions, each audited
 * (transitionEventStatus). in_progress -> final goes through finalizeEvent (actions/points),
 * which awards the points first: here it is refused with 'use_finalize'.
 */
export async function setEventStatus(eventId: string, to: EventStatus): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    z.string().uuid().parse(eventId);
    z.enum(EVENT_STATUSES).parse(to);
    const { data: c } = await createAdminClient().from('events').select('cancelled_at').eq('id', eventId).maybeSingle();
    if (c?.cancelled_at) throw new ActionError(ACT.wrongStatus, 'This event is cancelled: bring it back first');
    await transitionEventStatus(createAdminClient(), player.id, eventId, to, (from) => {
      if (to === 'final') throw new ActionError(ACT.useFinalize, `Finalize the event to award points (${from} -> final)`);
    });
    return null;
  });
}

/**
 * Commissioner: copy an event into a new draft in `seasonId` ("Masters (copy)"): its settings and
 * its own rounds (tees, no dates); no registration deadline, players, groups, teams, pods or results.
 * Returns the new event's id.
 */
export async function copyEvent(eventId: string, seasonId: string): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid('Invalid id').parse(eventId);
    const season = z.string().uuid('Choose a season').parse(seasonId);
    const admin = createAdminClient();
    const { data: src, error } = await admin.from('events').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!src) throw new ActionError(ACT.notFound, 'Event not found');
    const { data: seasonRow, error: sErr } = await admin.from('seasons').select('id').eq('id', season).maybeSingle();
    if (sErr) throw new Error(sErr.message);
    if (!seasonRow) throw new ActionError(ACT.notFound, 'Season not found');
    const { data: rounds, error: rErr } = await admin.from('rounds').select('round_number, tee_id, kind').eq('event_id', id);
    if (rErr) throw new Error(rErr.message);
    const copy = eventCopy(src as CopySource, (rounds ?? []) as CopyRound[], season);

    const { data: created, error: iErr } = await admin.from('events').insert(copy.fields).select('id').single();
    if (iErr || !created) throw new Error(iErr?.message ?? 'Could not copy the event');
    const newId = (created as { id: string }).id;
    if (copy.rounds.length) {
      const { error: rrErr } = await admin.from('rounds').insert(copy.rounds.map((r) => ({ ...r, event_id: newId })));
      if (rrErr) {
        await admin.from('events').delete().eq('id', newId);
        throw new Error(rrErr.message);
      }
    }
    const { error: aErr } = await admin.from('audit_log').insert({
      actor_player_id: player.id,
      entity: 'event',
      entity_id: newId,
      before: null,
      after: { action: 'copy', from: id, ...copy.fields, rounds: copy.rounds },
    });
    if (aErr) throw new Error(aErr.message);
    return { id: newId };
  });
}

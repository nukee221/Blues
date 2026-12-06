'use server';
import { z } from 'zod';
import { roundRobinSlots } from '@hgt/scoring';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { autoFlights, flightKey, mgEligible, mgTeams } from '@/lib/memberGuest';

async function mgEvent(id: string) {
  const admin = createAdminClient();
  const { data: ev, error } = await admin.from('events').select('id, status, format, scoring, team_size, mg_match_holes, mg_format, mg_winner_team_id').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
  if (!mgEligible(ev)) throw new ActionError(ACT.invalid, 'Member/guest needs a stroke-play best-ball event with teams of 2');
  return { admin, ev };
}

const log = (admin: ReturnType<typeof createAdminClient>, actor: string, id: string, before: unknown, after: unknown) =>
  admin.from('audit_log').insert({ actor_player_id: actor, entity: 'event', entity_id: id, before, after });

/** Commissioner: member/guest on (match length) or off, and how a hole is won. Logged. */
export async function setMemberGuest(eventId: string, s: { holes: 6 | 9 | 18 | null; format: 'four_ball' | 'scramble' | 'alt_shot' }): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const v = z.object({ holes: z.union([z.literal(6), z.literal(9), z.literal(18)]).nullable(), format: z.enum(['four_ball', 'scramble', 'alt_shot']) }).parse(s);
    if (v.format !== 'four_ball') throw new ActionError(ACT.invalid, 'Scramble and alternate shot are coming next: use four-ball for now');
    const { admin, ev } = await mgEvent(id);
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    const { error } = await admin.from('events').update({ mg_match_holes: v.holes, mg_format: v.format }).eq('id', id);
    if (error) throw new Error(error.message);
    await log(admin, player.id, id, { mg_match_holes: ev.mg_match_holes, mg_format: ev.mg_format }, { mg_match_holes: v.holes, mg_format: v.format });
    return null;
  });
}

/** Commissioner: each team's flight (A–D or none); `auto` deals them by team handicap into that many flights. Logged. */
export async function setTeamFlights(eventId: string, flights: Record<string, string | null> | { auto: number }): Promise<ActionResult<Record<string, string | null>>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const { admin, ev } = await mgEvent(id);
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    const teams = await mgTeams(admin, id);
    const want: Record<string, string | null> =
      'auto' in flights
        ? autoFlights(teams, z.number().int().min(1).max(4).parse(flights.auto))
        : z.record(z.string().uuid(), z.enum(['A', 'B', 'C', 'D']).nullable()).parse(flights);
    for (const t of teams) {
      if (!(t.id in want) || want[t.id] === t.flight) continue;
      const { error } = await admin.from('teams').update({ flight: want[t.id] }).eq('id', t.id).eq('event_id', id);
      if (error) throw new Error(error.message);
    }
    await log(admin, player.id, id, { team_flights: Object.fromEntries(teams.map((t) => [t.id, t.flight])) }, { team_flights: want });
    return want;
  });
}

/**
 * Commissioner: (re)make the round-robin schedule. Within each flight every team plays every other once; the
 * matches fill the event's rounds in order (18 ÷ match length matches per round). Returns how many matches did not
 * fit. Logged.
 */
export async function makeSchedule(eventId: string): Promise<ActionResult<{ matches: number; unplaced: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const { admin, ev } = await mgEvent(id);
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'The event is final');
    const holes = ev.mg_match_holes as number | null;
    if (!holes) throw new ActionError(ACT.invalid, 'Turn member/guest on first');
    const { data: rounds, error: rErr } = await admin.from('rounds').select('round_number, cancelled_at').eq('event_id', id).eq('kind', 'stroke').order('round_number');
    if (rErr) throw new Error(rErr.message);
    const roundNos = ((rounds ?? []) as { round_number: number; cancelled_at: string | null }[]).filter((r) => !r.cancelled_at).map((r) => r.round_number);
    if (roundNos.length === 0) throw new ActionError(ACT.invalid, 'Add the rounds first');
    const perRound = 18 / holes;
    const places = roundNos.flatMap((r) => Array.from({ length: perRound }, (_, s) => ({ round: r, segment: s })));
    const teams = await mgTeams(admin, id);
    if (teams.length < 2) throw new ActionError(ACT.invalid, 'Make the teams first');
    const rows: { event_id: string; round_number: number; segment: number; team_a: string; team_b: string }[] = [];
    let unplaced = 0;
    for (const f of [...new Set(teams.map((t) => flightKey(t.flight)))]) {
      const slots = roundRobinSlots(teams.filter((t) => flightKey(t.flight) === f).map((t) => t.id));
      slots.forEach((pairs, i) => {
        const at = places[i];
        if (!at) {
          unplaced += pairs.length;
          return;
        }
        for (const [a, b] of pairs) rows.push({ event_id: id, round_number: at.round, segment: at.segment, team_a: a, team_b: b });
      });
    }
    const { error: dErr } = await admin.from('mg_matches').delete().eq('event_id', id);
    if (dErr) throw new Error(dErr.message);
    if (rows.length) {
      const { error } = await admin.from('mg_matches').insert(rows);
      if (error) throw new Error(error.message);
    }
    await log(admin, player.id, id, null, { mg_schedule: rows.length, unplaced });
    return { matches: rows.length, unplaced };
  });
}

/** Commissioner: the overall winner after the shoot-out (null clears it). Logged. */
export async function setMgWinner(eventId: string, teamId: string | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const tid = z.string().uuid().nullable().parse(teamId);
    const { admin, ev } = await mgEvent(id);
    if (tid) {
      const { data: t } = await admin.from('teams').select('id').eq('id', tid).eq('event_id', id).maybeSingle();
      if (!t) throw new ActionError(ACT.notFound, 'Team not found');
    }
    const { error } = await admin.from('events').update({ mg_winner_team_id: tid }).eq('id', id);
    if (error) throw new Error(error.message);
    await log(admin, player.id, id, { mg_winner_team_id: ev.mg_winner_team_id }, { mg_winner_team_id: tid });
    return null;
  });
}

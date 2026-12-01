'use server';
import { z } from 'zod';
import { draftState, lineupState, type LineupSlot, type LineupState, type RcPick, type RcTeam } from '@hgt/scoring';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/**
 * Ryder Cup lineups (docs/formats/ryder-cup.md): after the draft, tee time by tee time, the first-pick team
 * sends a pair and the other team answers with its pair and the singles matchups. Captains act for their own
 * team (commissioners for either). The commissioner then makes one 2 v 2 group per tee time in round 1.
 */

const uuid = z.string().uuid('Invalid id');
type Client = ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createServerClient>>;
type Ev = { id: string; name: string; status: string; format: string | null; rc_red_captain: string | null; rc_blue_captain: string | null; rc_first_pick: string | null };

async function context(client: Client, eventId: string) {
  const { data: ev, error } = await client.from('events').select('id, name, status, format, rc_red_captain, rc_blue_captain, rc_first_pick').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
  if (ev.format !== 'ryder_cup') throw new ActionError(ACT.invalid, 'This is not a Ryder Cup');
  const e = ev as Ev;
  const [{ data: regs }, { data: picks }, { data: rows }] = await Promise.all([
    client.from('registrations').select('player_id, created_at').eq('event_id', eventId).eq('status', 'registered').order('created_at'),
    client.from('ryder_picks').select('player_id, team, pick_no').eq('event_id', eventId),
    client.from('ryder_lineups').select('slot, first_a, first_b, second_a, second_b, group_id').eq('event_id', eventId),
  ]);
  const field = ((regs ?? []) as { player_id: string }[]).map((r) => r.player_id);
  const pickRows = (picks ?? []) as { player_id: string; team: RcTeam; pick_no: number }[];
  const first: RcTeam = e.rc_first_pick === 'blue' ? 'blue' : 'red';
  const second: RcTeam = first === 'red' ? 'blue' : 'red';
  const draft = e.rc_red_captain && e.rc_blue_captain && pickRows.some((r) => r.pick_no === 0)
    ? draftState(field, { red: e.rc_red_captain, blue: e.rc_blue_captain }, pickRows.filter((r) => r.pick_no > 0).map((r): RcPick => ({ playerId: r.player_id, team: r.team, pickNo: r.pick_no })), first)
    : null;
  const lineupRows = ((rows ?? []) as { slot: number; first_a: string | null; first_b: string | null; second_a: string | null; second_b: string | null; group_id: string | null }[]);
  const slots: LineupSlot[] = lineupRows.map((r) => ({ slot: r.slot, firstA: r.first_a, firstB: r.first_b, secondA: r.second_a, secondB: r.second_b }));
  const teams = draft ? { first: draft[first], second: draft[second] } : null;
  const state = teams ? lineupState(teams.first, teams.second, slots) : null;
  return { ev: e, first, second, draft, teams, slots, state, grouped: lineupRows.some((r) => r.group_id) };
}

const captainOf = (ev: Ev, team: RcTeam) => (team === 'red' ? ev.rc_red_captain : ev.rc_blue_captain);

async function audit(actor: string, eventId: string, after: unknown) {
  const { error } = await createAdminClient().from('audit_log').insert({ actor_player_id: actor, entity: 'ryder_lineup', entity_id: eventId, before: null, after });
  if (error) throw new Error(error.message);
}

/**
 * The team whose turn it is submits: the first-pick team its pair (a, b) for the current tee time; the
 * other team its pair, `a` playing the singles against the first team's A player and `b` against B.
 */
export async function submitLineup(eventId: string, a: string, b: string): Promise<ActionResult<{ slot: number }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const pa = uuid.parse(a);
    const pb = uuid.parse(b);
    if (pa === pb) throw new ActionError(ACT.samePlayer, 'Choose two different players');
    const admin = createAdminClient();
    const c = await context(admin, id);
    if (!c.draft?.done || !c.state) throw new ActionError(ACT.wrongStatus, 'Finish the draft first');
    if (c.grouped) throw new ActionError(ACT.wrongStatus, 'The groups are made: lineups can no longer change');
    if (c.state.done || !c.state.turn || !c.state.slot) throw new ActionError(ACT.wrongStatus, 'Every tee time is set');
    const team = c.state.turn === 'first' ? c.first : c.second;
    if (player.id !== captainOf(c.ev, team) && !player.is_commissioner) throw new ActionError(ACT.invalid, `It is the ${team === 'red' ? 'Red' : 'Blue'} captain's turn`);
    const left = c.state.turn === 'first' ? c.state.firstLeft : c.state.secondLeft;
    if (!left.includes(pa) || !left.includes(pb)) throw new ActionError(ACT.invalid, 'Both players must be on the team and not already out');
    const slot = c.state.slot;
    const row: Record<string, string | number> = c.state.turn === 'first'
      ? { event_id: id, slot, first_a: pa, first_b: pb, updated_at: new Date().toISOString() }
      : { event_id: id, slot, second_a: pa, second_b: pb, updated_at: new Date().toISOString() };
    const { error } = await admin.from('ryder_lineups').upsert(row, { onConflict: 'event_id,slot' });
    if (error) throw new Error(error.message);
    await audit(player.id, id, { action: 'lineup', slot, team, a: pa, b: pb });
    return { slot };
  });
}

/** Commissioner: take back the last lineup step (before the groups are made). */
export async function undoLineup(eventId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const admin = createAdminClient();
    const c = await context(admin, id);
    if (c.grouped) throw new ActionError(ACT.wrongStatus, 'The groups are made: lineups can no longer change');
    const last = [...c.slots].sort((x, y) => y.slot - x.slot)[0];
    if (!last) throw new ActionError(ACT.invalid, 'Nothing to undo');
    const { error } = last.secondA
      ? await admin.from('ryder_lineups').update({ second_a: null, second_b: null }).eq('event_id', id).eq('slot', last.slot)
      : await admin.from('ryder_lineups').delete().eq('event_id', id).eq('slot', last.slot);
    if (error) throw new Error(error.message);
    await audit(player.id, id, { action: 'undo', slot: last.slot });
    return null;
  });
}

/**
 * Commissioner: one 2 v 2 group per tee time in round 1 (first team's pair, then the other team's), in
 * tee-time order. Set tee times and send the tee sheet on the round's groups page as usual.
 */
export async function makeRyderGroups(eventId: string): Promise<ActionResult<{ groups: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const admin = createAdminClient();
    const c = await context(admin, id);
    if (!c.state?.done) throw new ActionError(ACT.wrongStatus, 'Set every tee time first');
    if (c.grouped) throw new ActionError(ACT.wrongStatus, 'The groups are already made');
    const { data: round, error: rErr } = await admin.from('rounds').select('id').eq('event_id', id).eq('round_number', 1).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!round) throw new ActionError(ACT.noGroups, 'The event needs a round (course and date) first');
    const { data: existing } = await admin.from('groups').select('id').eq('round_id', round.id).limit(1);
    if ((existing ?? []).length) throw new ActionError(ACT.groupsLocked, 'Round 1 already has groups');
    for (const s of [...c.slots].sort((x, y) => x.slot - y.slot)) {
      const { data: g, error } = await admin.from('groups').insert({ round_id: round.id, start_hole: 1 }).select('id').single();
      if (error || !g) throw new Error(error?.message ?? 'Could not make a group');
      const { error: gpErr } = await admin.from('group_players').insert([s.firstA, s.firstB, s.secondA, s.secondB].map((pid) => ({ group_id: g.id, player_id: pid })));
      if (gpErr) throw new Error(gpErr.message);
      const { error: lErr } = await admin.from('ryder_lineups').update({ group_id: g.id }).eq('event_id', id).eq('slot', s.slot);
      if (lErr) throw new Error(lErr.message);
    }
    await audit(player.id, id, { action: 'make_groups', groups: c.slots.length });
    return { groups: c.slots.length };
  });
}

export type LineupView = {
  eventId: string;
  eventName: string;
  draftDone: boolean;
  first: RcTeam;
  second: RcTeam;
  teams: { first: string[]; second: string[] } | null;
  slots: LineupSlot[];
  state: LineupState | null;
  grouped: boolean;
  captains: { red: string | null; blue: string | null };
  names: Record<string, string>;
  /** Handicap index of each player (shown to everyone, as on Standings). */
  index: Record<string, number | null>;
  me: string;
  isCommissioner: boolean;
};

export async function getLineupView(eventId: string): Promise<ActionResult<LineupView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const supabase = await createServerClient();
    const c = await context(supabase, id);
    const ids = [...(c.teams?.first ?? []), ...(c.teams?.second ?? [])];
    const { data: people } = ids.length ? await supabase.from('public_players').select('id, name').in('id', ids) : { data: [] };
    const names: Record<string, string> = {};
    for (const p of (people ?? []) as { id: string; name: string }[]) names[p.id] = p.name;
    // The index through the service role: a player may read only their own players row.
    const { data: idx } = ids.length ? await createAdminClient().from('players').select('id, handicap_index').in('id', ids) : { data: [] };
    const index: Record<string, number | null> = {};
    for (const p of (idx ?? []) as { id: string; handicap_index: number | string | null }[]) index[p.id] = p.handicap_index == null ? null : Number(p.handicap_index);
    return {
      index,
      eventId: id,
      eventName: c.ev.name,
      draftDone: !!c.draft?.done,
      first: c.first,
      second: c.second,
      teams: c.teams,
      slots: [...c.slots].sort((x, y) => x.slot - y.slot),
      state: c.state,
      grouped: c.grouped,
      captains: { red: c.ev.rc_red_captain, blue: c.ev.rc_blue_captain },
      names,
      me: player.id,
      isCommissioner: player.is_commissioner === true,
    };
  });
}

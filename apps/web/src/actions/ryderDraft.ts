'use server';
import { z } from 'zod';
import { draftState, type DraftState, type RcPick, type RcTeam } from '@hgt/scoring';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/**
 * Ryder Cup captains' draft (docs/formats/ryder-cup.md): the commissioner starts it once registration
 * is closed (both captains registered, an even field); captains then pick in snake order; the
 * commissioner may pick for the team on the clock and undo the last pick. Writes use the service role
 * after the checks; every pick is audited.
 */

const uuid = z.string().uuid('Invalid id');
type Admin = ReturnType<typeof createAdminClient>;
type RcEvent = { id: string; name: string; status: string; format: string | null; rc_red_captain: string | null; rc_blue_captain: string | null; rc_first_pick: string | null };

async function rcEvent(client: Admin | Awaited<ReturnType<typeof createServerClient>>, eventId: string): Promise<RcEvent> {
  const { data, error } = await client.from('events').select('id, name, status, format, rc_red_captain, rc_blue_captain, rc_first_pick').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
  if (data.format !== 'ryder_cup') throw new ActionError(ACT.invalid, 'This is not a Ryder Cup');
  return data as RcEvent;
}

async function load(client: Admin | Awaited<ReturnType<typeof createServerClient>>, ev: RcEvent) {
  const [{ data: regs, error: rErr }, { data: picks, error: pErr }] = await Promise.all([
    client.from('registrations').select('player_id, created_at').eq('event_id', ev.id).eq('status', 'registered').order('created_at'),
    client.from('ryder_picks').select('player_id, team, pick_no').eq('event_id', ev.id),
  ]);
  if (rErr) throw new Error(rErr.message);
  if (pErr) throw new Error(pErr.message);
  const field = ((regs ?? []) as { player_id: string }[]).map((r) => r.player_id);
  const rows = (picks ?? []) as { player_id: string; team: RcTeam; pick_no: number }[];
  return { field, started: rows.some((r) => r.pick_no === 0), picks: rows.filter((r) => r.pick_no > 0).map((r): RcPick => ({ playerId: r.player_id, team: r.team, pickNo: r.pick_no })) };
}

const first = (ev: RcEvent): RcTeam => (ev.rc_first_pick === 'blue' ? 'blue' : 'red');

async function audit(admin: Admin, actor: string, eventId: string, after: unknown) {
  const { error } = await admin.from('audit_log').insert({ actor_player_id: actor, entity: 'ryder_draft', entity_id: eventId, before: null, after });
  if (error) throw new Error(error.message);
}

/** Commissioner: open the draft. Registration must be closed, both captains registered, and the field even. */
export async function startDraft(eventId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const admin = createAdminClient();
    const ev = await rcEvent(admin, id);
    if (ev.status !== 'registration_closed' && ev.status !== 'in_progress') throw new ActionError(ACT.wrongStatus, 'Close registration before the draft');
    if (!ev.rc_red_captain || !ev.rc_blue_captain) throw new ActionError(ACT.invalid, 'Choose both captains on the event form first');
    const { field, started } = await load(admin, ev);
    if (started) return null;
    if (!field.includes(ev.rc_red_captain) || !field.includes(ev.rc_blue_captain)) throw new ActionError(ACT.notRegistered, 'Both captains must be registered for the event');
    // Every tee time is 2 v 2, so each team needs an even number: the field is a multiple of 4 (20, 24, 28).
    if (field.length % 4 !== 0) throw new ActionError(ACT.invalid, `The field must be a multiple of 4 (e.g. 20, 24 or 28): ${field.length} registered`);
    const { error } = await admin.from('ryder_picks').insert([
      { event_id: id, player_id: ev.rc_red_captain, team: 'red', pick_no: 0, picked_by: player.id },
      { event_id: id, player_id: ev.rc_blue_captain, team: 'blue', pick_no: 0, picked_by: player.id },
    ]);
    if (error && error.code !== '23505') throw new Error(error.message);
    await audit(admin, player.id, id, { action: 'start', red: ev.rc_red_captain, blue: ev.rc_blue_captain, field: field.length });
    return null;
  });
}

/** The captain on the clock (or a commissioner, for that team) picks a registered player not on a team. */
export async function makePick(eventId: string, playerId: string): Promise<ActionResult<{ team: RcTeam; pickNo: number }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const pick = uuid.parse(playerId);
    const admin = createAdminClient();
    const ev = await rcEvent(admin, id);
    const { field, started, picks } = await load(admin, ev);
    if (!started) throw new ActionError(ACT.wrongStatus, 'The draft has not started');
    const s = draftState(field, { red: ev.rc_red_captain!, blue: ev.rc_blue_captain! }, picks, first(ev));
    if (s.done || !s.onClock) throw new ActionError(ACT.wrongStatus, 'The draft is over');
    const captainOnClock = s.onClock === 'red' ? ev.rc_red_captain : ev.rc_blue_captain;
    if (player.id !== captainOnClock && !player.is_commissioner) throw new ActionError(ACT.invalid, `It is the ${s.onClock === 'red' ? 'Red' : 'Blue'} captain's pick`);
    if (!s.available.includes(pick)) throw new ActionError(ACT.invalid, 'That player is not available');
    const { error } = await admin.from('ryder_picks').insert({ event_id: id, player_id: pick, team: s.onClock, pick_no: s.nextPick, picked_by: player.id });
    if (error) {
      if (error.code === '23505') throw new ActionError(ACT.statusConflict, 'Someone just picked; the board has been refreshed');
      throw new Error(error.message);
    }
    await audit(admin, player.id, id, { action: 'pick', pick_no: s.nextPick, team: s.onClock, player_id: pick });
    return { team: s.onClock, pickNo: s.nextPick };
  });
}

/** Commissioner: take back the last pick (the player goes back to the available list). */
export async function undoLastPick(eventId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const admin = createAdminClient();
    const ev = await rcEvent(admin, id);
    const { picks } = await load(admin, ev);
    const last = [...picks].sort((a, b) => b.pickNo - a.pickNo)[0];
    if (!last) throw new ActionError(ACT.invalid, 'No picks to undo');
    const { error } = await admin.from('ryder_picks').delete().eq('event_id', id).eq('pick_no', last.pickNo);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, id, { action: 'undo', pick_no: last.pickNo, team: last.team, player_id: last.playerId });
    return null;
  });
}

export type DraftView = DraftState & {
  eventId: string;
  eventName: string;
  eventStatus: string;
  started: boolean;
  firstPick: RcTeam;
  captains: { red: string | null; blue: string | null };
  fieldSize: number;
  names: Record<string, string>;
  /** Handicap index of every player in the field (helps the captains pick). */
  index: Record<string, number | null>;
  /** Pick number of each drafted player. */
  pickNoOf: Record<string, number>;
  me: string;
  isCommissioner: boolean;
};

/** The draft board, read with the signed-in user's client (drafts of visible events only). */
export async function getDraftView(eventId: string): Promise<ActionResult<DraftView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const supabase = await createServerClient();
    const ev = await rcEvent(supabase, id);
    const { field, started, picks } = await load(supabase, ev);
    const ids = [...new Set([...field, ev.rc_red_captain, ev.rc_blue_captain].filter((x): x is string => !!x))];
    // Names from public_players (a player may read only their own players row); the handicap index,
    // shown to everyone on Standings too, through the service role.
    const [{ data: people, error }, { data: idx, error: iErr }] = ids.length
      ? await Promise.all([
          supabase.from('public_players').select('id, name').in('id', ids),
          createAdminClient().from('players').select('id, handicap_index').in('id', ids),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (error) throw new Error(error.message);
    if (iErr) throw new Error(iErr.message);
    const names: Record<string, string> = {};
    const index: Record<string, number | null> = {};
    for (const p of (people ?? []) as { id: string; name: string }[]) names[p.id] = p.name;
    for (const p of (idx ?? []) as { id: string; handicap_index: number | string | null }[]) index[p.id] = p.handicap_index == null ? null : Number(p.handicap_index);
    const s = ev.rc_red_captain && ev.rc_blue_captain
      ? draftState(field, { red: ev.rc_red_captain, blue: ev.rc_blue_captain }, started ? picks : [], first(ev))
      : { red: [], blue: [], available: field, nextPick: 1, onClock: null, done: false };
    return {
      ...s,
      onClock: started ? s.onClock : null,
      eventId: id,
      eventName: ev.name,
      eventStatus: ev.status,
      started,
      firstPick: first(ev),
      captains: { red: ev.rc_red_captain, blue: ev.rc_blue_captain },
      fieldSize: field.length,
      names,
      index,
      pickNoOf: Object.fromEntries(picks.map((p) => [p.playerId, p.pickNo])),
      me: player.id,
      isCommissioner: player.is_commissioner === true,
    };
  });
}

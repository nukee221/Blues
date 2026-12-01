'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

const schema = z.object({
  eventId: z.string().uuid(),
  teamSize: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  teams: z
    .array(z.object({ name: z.string().trim().min(1, 'Every team needs a name').max(60), playerIds: z.array(z.string().uuid()).min(1) }))
    .max(100),
});

/**
 * Replaces an event's teams (and its team size). Every player must be registered for the event
 * and on one team at most; a team has at most `teamSize` players. Not allowed once final.
 */
export async function saveTeams(input: { eventId: string; teamSize: number; teams: { name: string; playerIds: string[] }[] }): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const s = schema.parse(input);
    const admin = createAdminClient();
    const { data: ev, error: eErr } = await admin.from('events').select('id, status, team_size').eq('id', s.eventId).maybeSingle();
    if (eErr) throw new Error(eErr.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'This event is final; reopen it to change teams');

    const ids = s.teams.flatMap((t) => t.playerIds);
    if (new Set(ids).size !== ids.length) throw new ActionError(ACT.duplicatePlayer, 'A player is on two teams');
    const big = s.teams.find((t) => t.playerIds.length > s.teamSize);
    if (big) throw new ActionError(ACT.invalid, `${big.name} has more than ${s.teamSize} players`);
    if (ids.length) {
      const { data: regs, error } = await admin.from('registrations').select('player_id').eq('event_id', s.eventId).eq('status', 'registered').in('player_id', ids);
      if (error) throw new Error(error.message);
      if ((regs ?? []).length !== ids.length) throw new ActionError(ACT.notRegistered, 'Every team player must be registered for the event');
    }

    const { data: before } = await admin.from('teams').select('name, team_members(player_id)').eq('event_id', s.eventId).order('sort_order');
    const { error: dErr } = await admin.from('teams').delete().eq('event_id', s.eventId);
    if (dErr) throw new Error(dErr.message);
    for (const [i, t] of s.teams.entries()) {
      const { data: team, error } = await admin.from('teams').insert({ event_id: s.eventId, name: t.name, sort_order: i }).select('id').single();
      if (error) throw new Error(error.message);
      const { error: mErr } = await admin.from('team_members').insert(t.playerIds.map((player_id) => ({ team_id: team.id, event_id: s.eventId, player_id })));
      if (mErr) throw new Error(mErr.message);
    }
    const { error: uErr } = await admin.from('events').update({ team_size: s.teamSize }).eq('id', s.eventId);
    if (uErr) throw new Error(uErr.message);
    const { error: aErr } = await admin.from('audit_log').insert({
      actor_player_id: player.id,
      entity: 'teams',
      entity_id: s.eventId,
      before: { team_size: ev.team_size, teams: before ?? [] },
      after: { team_size: s.teamSize, teams: s.teams },
    });
    if (aErr) throw new Error(aErr.message);
    return null;
  });
}

/** Commissioner: let players choose a partner for this event (or stop it). Picks already made are kept. */
export async function setPartnerChoice(eventId: string, on: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('partner_choice').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    const { error: uErr } = await admin.from('events').update({ partner_choice: on === true }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { partner_choice: ev.partner_choice }, after: { partner_choice: on === true } });
    return null;
  });
}

/**
 * A registered player picks (or clears, with null) their partner. Runs with the player's own client:
 * the database only allows it while registration is open, picks are on, and both are registered.
 */
export async function setMyPartner(eventId: string, partnerId: string | null): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const partner = partnerId === null ? null : z.string().uuid().parse(partnerId);
    if (partner === player.id) throw new ActionError(ACT.invalid, 'Pick someone other than yourself');
    const supabase = await createServerClient();
    const { error } = partner === null
      ? await supabase.from('partner_requests').delete().eq('event_id', id).eq('player_id', player.id)
      : await supabase.from('partner_requests').upsert({ event_id: id, player_id: player.id, partner_id: partner }, { onConflict: 'event_id,player_id' });
    if (error) {
      if (error.code === '42501') throw new ActionError(ACT.registrationClosed, 'Partner picks are closed for this event, or that player is not registered');
      throw new Error(error.message);
    }
    return null;
  });
}

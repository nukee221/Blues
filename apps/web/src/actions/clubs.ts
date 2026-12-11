'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser, type PlayerRow } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { isClubAdmin, type Club } from '@/lib/clubs';
import { clubsChanged } from '@/lib/remember';

/** Clubs and rosters (Batch 7 step 1b, 0065). Service role after the checks here; RLS has no policies. */
type Admin = ReturnType<typeof createAdminClient>;
const uuid = z.string().uuid();
const clubName = z.string().trim().min(2, 'Name the club').max(60, 'That name is too long');

async function getClub(admin: Admin, id: string): Promise<Club> {
  const { data } = await admin.from('clubs').select('id, name, status, is_tour').eq('id', uuid.parse(id)).maybeSingle();
  if (!data) throw new ActionError(ACT.notFound, 'Club not found');
  return data as Club;
}

async function requireClubAdmin(admin: Admin, clubId: string, player: PlayerRow): Promise<Club> {
  const club = await getClub(admin, clubId);
  if (club.status !== 'active' || !(await isClubAdmin(admin, club, player))) throw new ActionError(ACT.notClubAdmin, 'Only the club’s admins can do that');
  return club;
}

async function membership(admin: Admin, clubId: string, playerId: string) {
  const { data } = await admin.from('club_members').select('status, role').eq('club_id', clubId).eq('player_id', playerId).maybeSingle();
  return data as { status: 'invited' | 'requested' | 'active'; role: 'admin' | 'member' } | null;
}

async function setStatus(admin: Admin, clubId: string, playerId: string, status: 'invited' | 'requested' | 'active') {
  const { error } = await admin.from('club_members').upsert({ club_id: clubId, player_id: playerId, status });
  if (error) throw new Error(error.message);
  clubsChanged();
}

async function drop(admin: Admin, clubId: string, playerId: string) {
  const { error } = await admin.from('club_members').delete().eq('club_id', clubId).eq('player_id', playerId);
  if (error) throw new Error(error.message);
  clubsChanged();
}

/** Ask to start a club: waits for a commissioner; the asker is its first admin. */
export async function requestClub(name: string): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const { count } = await admin.from('clubs').select('id', { count: 'exact', head: true }).eq('created_by', player.id).eq('status', 'pending');
    if ((count ?? 0) >= 2) throw new ActionError(ACT.invalid, 'You already have clubs waiting for approval');
    const { data, error } = await admin.from('clubs').insert({ name: clubName.parse(name), created_by: player.id }).select('id').single();
    if (error?.code === '23505') throw new ActionError(ACT.invalid, 'There is already a club with that name');
    if (error || !data) throw new Error(error?.message ?? 'Could not save the club');
    const { error: e2 } = await admin.from('club_members').insert({ club_id: data.id, player_id: player.id, status: 'active', role: 'admin' });
    if (e2) throw new Error(e2.message);
    clubsChanged();
    return { id: data.id as string };
  });
}

/** Commissioner: approve or turn down a new club. */
export async function reviewClub(clubId: string, approve: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await getClub(admin, clubId);
    if (club.status !== 'pending') throw new ActionError(ACT.invalid, 'That club was already reviewed');
    const { error } = await admin.from('clubs').update({ status: approve ? 'active' : 'declined' }).eq('id', club.id);
    if (error) throw new Error(error.message);
    clubsChanged();
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'club', entity_id: club.id, before: { status: 'pending' }, after: { status: approve ? 'active' : 'declined', name: club.name } });
    return null;
  });
}

/** A player asks to join (or accepts, if the club already invited them). */
export async function askToJoin(clubId: string): Promise<ActionResult<{ status: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await getClub(admin, clubId);
    if (club.status !== 'active') throw new ActionError(ACT.notFound, 'Club not found');
    const m = await membership(admin, club.id, player.id);
    if (m?.status === 'active' || m?.status === 'requested') return { status: m.status };
    const status = m?.status === 'invited' ? 'active' : 'requested';
    await setStatus(admin, club.id, player.id, status);
    return { status };
  });
}

/** A player answers an invite. */
export async function answerInvite(clubId: string, accept: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const m = await membership(admin, uuid.parse(clubId), player.id);
    if (m?.status !== 'invited') throw new ActionError(ACT.notFound, 'No invite from that club');
    if (accept) await setStatus(admin, clubId, player.id, 'active');
    else await drop(admin, clubId, player.id);
    return null;
  });
}

/** Leave a club, or take back a request. The tour's roster is changed by the commissioners; a club keeps an admin. */
export async function leaveClub(clubId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await getClub(admin, clubId);
    const m = await membership(admin, club.id, player.id);
    if (!m) return null;
    if (club.is_tour && m.status === 'active') throw new ActionError(ACT.invalid, 'Ask a commissioner to take you off the tour roster');
    if (m.role === 'admin' && m.status === 'active') {
      const { count } = await admin.from('club_members').select('player_id', { count: 'exact', head: true }).eq('club_id', club.id).eq('role', 'admin').eq('status', 'active');
      if ((count ?? 0) <= 1) throw new ActionError(ACT.invalid, 'Make someone else an admin first');
    }
    await drop(admin, club.id, player.id);
    return null;
  });
}

/** Clubs can find me (private profile switch). */
export async function setFindable(findable: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { error } = await createAdminClient().from('players').update({ findable: z.boolean().parse(findable) }).eq('id', player.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

export type FoundPlayer = { id: string; name: string; homeClub: string | null };

/** Club admin: players who can be found by name and are not on the club yet (at most 10). */
export async function findPlayers(clubId: string, query: string): Promise<ActionResult<FoundPlayer[]>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await requireClubAdmin(admin, clubId, player);
    const q = z.string().trim().min(2, 'Type at least 2 letters').max(60).parse(query).replace(/[%_\\,()]/g, ' ');
    const { data: inClub } = await admin.from('club_members').select('player_id').eq('club_id', club.id);
    const skip = new Set(((inClub ?? []) as { player_id: string }[]).map((m) => m.player_id));
    const { data } = await admin.from('players').select('id, name, home_club').eq('findable', true).ilike('name', `%${q}%`).order('name').limit(30);
    return ((data ?? []) as { id: string; name: string; home_club: string | null }[])
      .filter((p) => !skip.has(p.id))
      .slice(0, 10)
      .map((p) => ({ id: p.id, name: p.name, homeClub: p.home_club }));
  });
}

/** Club admin: invite a player (or let them in, if they already asked). */
export async function invitePlayer(clubId: string, playerId: string): Promise<ActionResult<{ status: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await requireClubAdmin(admin, clubId, player);
    const id = uuid.parse(playerId);
    const { data: who } = await admin.from('players').select('id, findable').eq('id', id).maybeSingle();
    const m = await membership(admin, club.id, id);
    if (!who || (!who.findable && m?.status !== 'requested')) throw new ActionError(ACT.notFound, 'Player not found');
    if (m?.status === 'active' || m?.status === 'invited') return { status: m.status };
    const status = m?.status === 'requested' ? 'active' : 'invited';
    await setStatus(admin, club.id, id, status);
    return { status };
  });
}

/** Club admin: let a player in who asked, or turn the request down. */
export async function answerRequest(clubId: string, playerId: string, approve: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await requireClubAdmin(admin, clubId, player);
    const id = uuid.parse(playerId);
    const m = await membership(admin, club.id, id);
    if (m?.status !== 'requested') throw new ActionError(ACT.notFound, 'No request from that player');
    if (approve) await setStatus(admin, club.id, id, 'active');
    else await drop(admin, club.id, id);
    return null;
  });
}

/** Club admin: take back an invite, remove a member (not on the tour: that is the Players page), or change a role. */
export async function removeFromClub(clubId: string, playerId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await requireClubAdmin(admin, clubId, player);
    const id = uuid.parse(playerId);
    const m = await membership(admin, club.id, id);
    if (!m) return null;
    if (club.is_tour && m.status === 'active') throw new ActionError(ACT.invalid, 'Take players off the tour on the Players page');
    if (m.role === 'admin' && m.status === 'active') throw new ActionError(ACT.invalid, 'Make them a member first');
    await drop(admin, club.id, id);
    return null;
  });
}

export async function setClubRole(clubId: string, playerId: string, role: 'admin' | 'member'): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const club = await requireClubAdmin(admin, clubId, player);
    const id = uuid.parse(playerId);
    const r = z.enum(['admin', 'member']).parse(role);
    const m = await membership(admin, club.id, id);
    if (m?.status !== 'active') throw new ActionError(ACT.notFound, 'Not a member');
    if (r === 'member' && m.role === 'admin') {
      const { count } = await admin.from('club_members').select('player_id', { count: 'exact', head: true }).eq('club_id', club.id).eq('role', 'admin').eq('status', 'active');
      if ((count ?? 0) <= 1 && !club.is_tour) throw new ActionError(ACT.invalid, 'A club needs at least one admin');
    }
    const { error } = await admin.from('club_members').update({ role: r }).eq('club_id', club.id).eq('player_id', id);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Commissioner: rename the tour (the name at the top for tour members). */
export async function renameTour(name: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data: tour } = await admin.from('clubs').select('id, name').eq('is_tour', true).single();
    if (!tour) throw new ActionError(ACT.notFound, 'Tour not found');
    const n = clubName.parse(name);
    const { error } = await admin.from('clubs').update({ name: n }).eq('id', tour.id);
    if (error?.code === '23505') throw new ActionError(ACT.invalid, 'There is already a club with that name');
    if (error) throw new Error(error.message);
    clubsChanged();
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'club', entity_id: tour.id, before: { name: tour.name }, after: { name: n } });
    return null;
  });
}

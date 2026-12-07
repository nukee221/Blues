import 'server-only';
import type { createAdminClient } from '@/lib/supabase/admin';
import type { PlayerRow } from '@/lib/auth';

/** Clubs and rosters (Batch 7 step 1b, 0065): shared reads for the club pages and actions. */
type Admin = ReturnType<typeof createAdminClient>;
export type Club = { id: string; name: string; status: string; is_tour: boolean };
export type MemberStatus = 'invited' | 'requested' | 'active';
export type Member = { playerId: string; name: string; homeClub: string | null; photoVersion: number; status: MemberStatus; role: 'admin' | 'member' };

/** A club admin: role admin on the club, or a commissioner for the tour club. */
export async function isClubAdmin(admin: Admin, club: Club, player: PlayerRow): Promise<boolean> {
  if (club.is_tour && player.is_commissioner) return true;
  const { data } = await admin.from('club_members').select('role, status').eq('club_id', club.id).eq('player_id', player.id).maybeSingle();
  return data?.role === 'admin' && data.status === 'active';
}

/** Everyone on a club's list (active, invited, asked), by name. */
export async function clubMembers(admin: Admin, clubId: string): Promise<Member[]> {
  const { data } = await admin.from('club_members').select('player_id, status, role, players(name, home_club, photo_version)').eq('club_id', clubId);
  return ((data ?? []) as unknown as { player_id: string; status: MemberStatus; role: 'admin' | 'member'; players: { name: string; home_club: string | null; photo_version: number } | null }[])
    .map((m) => ({ playerId: m.player_id, name: m.players?.name ?? 'Player', homeClub: m.players?.home_club ?? null, photoVersion: m.players?.photo_version ?? 0, status: m.status, role: m.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type MyClub = Club & { myStatus: MemberStatus; myRole: 'admin' | 'member' };

/** The clubs I'm on, invited to or asked to join (and pending clubs I asked to start). */
export async function myClubs(admin: Admin, playerId: string): Promise<MyClub[]> {
  const { data } = await admin.from('club_members').select('status, role, clubs(id, name, status, is_tour)').eq('player_id', playerId);
  return ((data ?? []) as unknown as { status: MemberStatus; role: 'admin' | 'member'; clubs: Club | null }[])
    .filter((m) => m.clubs && m.clubs.status !== 'declined')
    .map((m) => ({ ...m.clubs!, myStatus: m.status, myRole: m.role }))
    .sort((a, b) => Number(b.is_tour) - Number(a.is_tour) || a.name.localeCompare(b.name));
}

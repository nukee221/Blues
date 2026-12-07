'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getStandings } from '@/actions/points';
import { pickCurrentSeason } from '@/lib/standings';
import { REASON_TEXT, suggestPeople, type Reason } from '@/lib/suggestions';

/** Following players (0031). Writes through the service role for the signed-in player only. */

const uuid = z.string().uuid('Invalid id');

export async function followPlayer(playerId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(playerId);
    if (id === player.id) throw new ActionError(ACT.samePlayer, 'You cannot follow yourself');
    const { error } = await createAdminClient().from('follows').insert({ follower_id: player.id, followee_id: id });
    if (error && error.code !== '23505') {
      if (error.code === '23503') throw new ActionError(ACT.notFound, 'Player not found');
      throw new Error(error.message);
    }
    return null;
  });
}

export async function unfollowPlayer(playerId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(playerId);
    const { error } = await createAdminClient().from('follows').delete().eq('follower_id', player.id).eq('followee_id', id);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** A player's followers and following counts, and whether the viewer follows them. */
export async function getFollowInfo(playerId: string): Promise<ActionResult<{ followers: number; following: number; iFollow: boolean }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(playerId);
    const supabase = await createServerClient();
    const [{ count: followers }, { count: following }, { data: mine }] = await Promise.all([
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', id),
      supabase.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', id),
      supabase.from('follows').select('followee_id').eq('follower_id', player.id).eq('followee_id', id).maybeSingle(),
    ]);
    return { followers: followers ?? 0, following: following ?? 0, iFollow: !!mine };
  });
}

export type FollowingRow = { playerId: string; name: string; photoVersion: number; position: number | null; tied: boolean; points: number | null; nextEvent: { id: string; name: string } | null };
export type Suggestion = { playerId: string; name: string; photoVersion: number; reasons: string[] };

/** The players I follow (season standing and next event) and people I may know. */
export async function getMyFollows(): Promise<ActionResult<{ following: FollowingRow[]; suggestions: Suggestion[] }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const supabase = await createServerClient();
    const admin = createAdminClient();
    const { data: f } = await supabase.from('follows').select('followee_id').eq('follower_id', player.id);
    const followIds = ((f ?? []) as { followee_id: string }[]).map((x) => x.followee_id);

    // Season standing for the followed players.
    const { data: seasons } = await supabase.from('seasons').select('id, year');
    const season = pickCurrentSeason((seasons ?? []) as { id: string; year: number }[]);
    const standings = season && followIds.length ? await getStandings(season.id) : null;
    const rowOf = new Map((standings?.ok ? standings.data : []).map((r) => [r.playerId, r]));

    // Next event each followed player is registered for (published / closed / in progress, by first round date).
    const { data: regs } = followIds.length
      ? await supabase.from('registrations').select('player_id, events(id, name, status, rounds(play_date))').in('player_id', followIds).eq('status', 'registered')
      : { data: [] };
    const today = new Date().toISOString().slice(0, 10);
    const nextOf = new Map<string, { id: string; name: string; date: string }>();
    for (const r of (regs ?? []) as unknown as { player_id: string; events: { id: string; name: string; status: string; rounds: { play_date: string | null }[] } | null }[]) {
      const ev = r.events;
      if (!ev || !['published', 'registration_closed', 'in_progress'].includes(ev.status)) continue;
      const dates = ev.rounds.map((x) => x.play_date).filter((d): d is string => !!d).sort();
      const date = dates.find((d) => d >= today) ?? dates.at(-1) ?? '9999-12-31';
      const cur = nextOf.get(r.player_id);
      if (!cur || date < cur.date) nextOf.set(r.player_id, { id: ev.id, name: ev.name, date });
    }

    // People you may know: group mates, same home club, teammates, same upcoming events.
    const links: { playerId: string; reason: Reason }[] = [];
    const { data: myGroups } = await admin.from('group_players').select('group_id').eq('player_id', player.id);
    const gids = ((myGroups ?? []) as { group_id: string }[]).map((g) => g.group_id);
    if (gids.length) {
      const { data: mates } = await admin.from('group_players').select('player_id').in('group_id', gids);
      for (const m of (mates ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'group' });
    }
    const { data: myTeams } = await admin.from('team_members').select('team_id').eq('player_id', player.id);
    const tids = ((myTeams ?? []) as { team_id: string }[]).map((t) => t.team_id);
    if (tids.length) {
      const { data: tm } = await admin.from('team_members').select('player_id').in('team_id', tids);
      for (const m of (tm ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'team' });
    }
    const { data: myRyder } = await admin.from('ryder_picks').select('event_id, team').eq('player_id', player.id);
    for (const r of (myRyder ?? []) as { event_id: string; team: string }[]) {
      const { data: same } = await admin.from('ryder_picks').select('player_id').eq('event_id', r.event_id).eq('team', r.team);
      for (const m of (same ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'team' });
    }
    if (player.home_club) {
      const { data: club } = await admin.from('players').select('id').eq('on_tour', true).ilike('home_club', player.home_club);
      for (const m of (club ?? []) as { id: string }[]) links.push({ playerId: m.id, reason: 'club' });
    }
    const { data: myRegs } = await admin.from('registrations').select('event_id, events(status)').eq('player_id', player.id).eq('status', 'registered');
    const upcoming = ((myRegs ?? []) as unknown as { event_id: string; events: { status: string } | null }[])
      .filter((r) => r.events && ['published', 'registration_closed'].includes(r.events.status))
      .map((r) => r.event_id);
    if (upcoming.length) {
      const { data: same } = await admin.from('registrations').select('player_id').in('event_id', upcoming).eq('status', 'registered');
      for (const m of (same ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'event' });
    }

    // Everyday rounds played together, and players on the same (non-tour) clubs.
    const { data: myCasual } = await admin.from('casual_round_players').select('round_id').eq('player_id', player.id);
    const rids = ((myCasual ?? []) as { round_id: string }[]).map((r) => r.round_id);
    if (rids.length) {
      const { data: mates } = await admin.from('casual_round_players').select('player_id').in('round_id', rids).not('player_id', 'is', null);
      for (const m of (mates ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'round' });
    }
    const { data: myClubRows } = await admin.from('club_members').select('club_id, clubs(is_tour)').eq('player_id', player.id).eq('status', 'active');
    const cids = ((myClubRows ?? []) as unknown as { club_id: string; clubs: { is_tour: boolean } | null }[]).filter((c) => !c.clubs?.is_tour).map((c) => c.club_id);
    if (cids.length) {
      const { data: mates } = await admin.from('club_members').select('player_id').in('club_id', cids).eq('status', 'active');
      for (const m of (mates ?? []) as { player_id: string }[]) links.push({ playerId: m.player_id, reason: 'clubmate' });
    }

    const ids = [...new Set([...followIds, ...links.map((l) => l.playerId)])];
    // Names for anyone followed (self sign-ups are not in public_players); suggestions stay tour players.
    const { data: people } = ids.length ? await admin.from('players').select('id, name, photo_version').in('id', ids) : { data: [] };
    const personOf = new Map(((people ?? []) as { id: string; name: string; photo_version: number | null }[]).map((p) => [p.id, p]));
    const nameOf = (id: string) => personOf.get(id)?.name ?? 'Player';

    const following: FollowingRow[] = followIds
      .map((id) => {
        const row = rowOf.get(id);
        const next = nextOf.get(id);
        return {
          playerId: id, name: nameOf(id), photoVersion: Number(personOf.get(id)?.photo_version ?? 0),
          position: row ? row.position : null, tied: row?.tied ?? false, points: row ? row.total : null,
          nextEvent: next ? { id: next.id, name: next.name } : null,
        };
      })
      .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999) || a.name.localeCompare(b.name));
    const suggestions: Suggestion[] = suggestPeople(player.id, new Set(followIds), links.filter((l) => personOf.has(l.playerId)), nameOf).map((s) => ({
      playerId: s.playerId, name: nameOf(s.playerId), photoVersion: Number(personOf.get(s.playerId)?.photo_version ?? 0), reasons: s.reasons.map((r) => REASON_TEXT[r]),
    }));
    return { following, suggestions };
  });
}

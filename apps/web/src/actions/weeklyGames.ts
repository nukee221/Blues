'use server';
import { z } from 'zod';
import { requireUser, type PlayerRow } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { isClubAdmin, type Club } from '@/lib/clubs';
import { gameDay } from '@/lib/weeklyGame';
import { getWeeklyGame, todayCentral, weekView, type WeeklyGame } from '@/lib/weeklyGameServer';

/** Club weekly money games (0086). Any active member sets one up; the organizer and the club's admins change it. */
type Admin = ReturnType<typeof createAdminClient>;
const uuid = z.string().uuid();

const gameSchema = z.object({
  name: z.string().trim().min(2, 'Name the game').max(40, 'That name is too long'),
  weekday: z.number().int().min(0).max(6),
  courseId: uuid,
  buyInCents: z.number().int().min(0).max(100000),
  payout: z.enum(['skins', 'places', 'both']),
  skinsShare: z.number().int().min(0).max(100),
  places: z.array(z.number().int().min(1).max(100)).min(1, 'Add at least one place').max(5, 'Up to 5 places'),
  counts: z.enum(['net', 'gross']),
  percent: z.number().int().min(0).max(100),
  offLow: z.boolean(),
}).refine((s) => s.places.reduce((a, b) => a + b, 0) === 100, { message: 'The places need to add up to 100%', path: ['places'] });

async function activeMember(admin: Admin, club: Club, player: PlayerRow) {
  if (await isClubAdmin(admin, club, player)) return true;
  const { data } = await admin.from('club_members').select('status').eq('club_id', club.id).eq('player_id', player.id).maybeSingle();
  return data?.status === 'active';
}

async function clubOf(admin: Admin, id: string): Promise<Club> {
  const { data } = await admin.from('clubs').select('id, name, status, is_tour').eq('id', uuid.parse(id)).maybeSingle();
  if (!data || (data as Club).status !== 'active') throw new ActionError(ACT.notFound, 'Club not found');
  return data as Club;
}

async function editable(admin: Admin, gameId: string, player: PlayerRow): Promise<{ g: WeeklyGame; club: Club }> {
  const g = await getWeeklyGame(admin, uuid.parse(gameId));
  if (!g) throw new ActionError(ACT.notFound, 'Game not found');
  const club = await clubOf(admin, g.clubId);
  if (g.createdBy !== player.id && !(await isClubAdmin(admin, club, player))) throw new ActionError(ACT.notClubAdmin, 'Only the organizer or a club admin can change this game');
  return { g, club };
}

export async function saveWeeklyGame(clubId: string, gameId: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const s = gameSchema.parse(input);
    const { data: course } = await admin.from('courses').select('id').eq('id', s.courseId).maybeSingle();
    if (!course) throw new ActionError(ACT.invalid, 'Pick a course');
    const row = {
      name: s.name, weekday: s.weekday, course_id: s.courseId, buy_in_cents: s.buyInCents, payout: s.payout, skins_share: s.skinsShare,
      places: s.places, counts: s.counts, percent: s.counts === 'net' ? s.percent : 100, off_low: s.counts === 'net' && s.offLow,
    };
    if (gameId) {
      const { g } = await editable(admin, gameId, player);
      const { error } = await admin.from('club_weekly_games').update(row).eq('id', g.id);
      if (error) throw new Error(error.message);
      return { id: g.id };
    }
    const club = await clubOf(admin, clubId);
    if (!(await activeMember(admin, club, player))) throw new ActionError(ACT.notClubAdmin, 'Only the club’s members can set up a weekly game');
    const { data, error } = await admin.from('club_weekly_games').insert({ ...row, club_id: club.id, created_by: player.id }).select('id').single();
    if (error || !data) throw new Error(error?.message ?? 'Could not save the game');
    return { id: data.id as string };
  });
}

/** Stop the game. Past weeks and the money list stay. */
export async function stopWeeklyGame(gameId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const { g } = await editable(admin, gameId, player);
    const { error } = await admin.from('club_weekly_games').update({ active: false }).eq('id', g.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Sign up for (or drop out of) this week's game, until you tee off. */
export async function signUpWeekly(gameId: string, join: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const g = await getWeeklyGame(admin, uuid.parse(gameId));
    if (!g || !g.active) throw new ActionError(ACT.notFound, 'Game not found');
    const club = await clubOf(admin, g.clubId);
    if (!(await activeMember(admin, club, player))) throw new ActionError(ACT.notClubAdmin, 'Only the club’s members can play');
    const date = gameDay(g.weekday, todayCentral());
    const w = await weekView(admin, g, date);
    if (w.teedOff.has(player.id)) throw new ActionError(ACT.invalid, 'You’ve teed off, so you can’t change this week now');
    const { error } = join
      ? await admin.from('club_weekly_signups').upsert({ game_id: g.id, play_date: date, player_id: player.id })
      : await admin.from('club_weekly_signups').delete().eq('game_id', g.id).eq('play_date', date).eq('player_id', player.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

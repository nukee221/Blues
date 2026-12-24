import 'server-only';
import type { createAdminClient } from '@/lib/supabase/admin';
import { getTeeInfo } from '@/lib/courses';
import { TOUR_TZ } from '@/lib/time';
import { withLeft } from '@/lib/leftEarlyServer';
import { allRows } from '@/lib/allRows';
import { pastLeft, playOrder } from '@/lib/roundCompletion';
import type { TeeInfo } from '@hgt/scoring';
import { weeklyResults, type WeeklyEntry, type WeeklyResult, type WeeklySettings } from '@/lib/weeklyGame';

/** Club weekly money games (0086): reads for the club pages and actions. */
type Admin = ReturnType<typeof createAdminClient>;

export type WeeklyGame = WeeklySettings & {
  id: string; clubId: string; createdBy: string | null; name: string; weekday: number; courseId: string; courseName: string; active: boolean;
};

const COLS = 'id, club_id, created_by, name, weekday, course_id, buy_in_cents, payout, skins_share, places, counts, percent, off_low, active, courses(name)';
type Row = {
  id: string; club_id: string; created_by: string | null; name: string; weekday: number; course_id: string; buy_in_cents: number;
  payout: WeeklySettings['payout']; skins_share: number; places: number[]; counts: 'net' | 'gross'; percent: number; off_low: boolean; active: boolean;
  courses: { name: string } | null;
};
const toGame = (r: Row): WeeklyGame => ({
  id: r.id, clubId: r.club_id, createdBy: r.created_by, name: r.name, weekday: r.weekday, courseId: r.course_id, courseName: r.courses?.name ?? 'Course',
  active: r.active, buyInCents: r.buy_in_cents, payout: r.payout, skinsShare: r.skins_share, places: r.places, counts: r.counts, percent: r.percent, offLow: r.off_low,
});

export const todayCentral = () => new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());

/** A club's weekly games that are still on; null before 0086 is on the database. */
export async function clubWeeklyGames(admin: Admin, clubId: string): Promise<WeeklyGame[] | null> {
  const { data, error } = await admin.from('club_weekly_games').select(COLS).eq('club_id', clubId).eq('active', true).order('weekday').order('name');
  if (error) return null;
  return ((data ?? []) as unknown as Row[]).map(toGame);
}

export async function getWeeklyGame(admin: Admin, id: string): Promise<WeeklyGame | null> {
  const { data, error } = await admin.from('club_weekly_games').select(COLS).eq('id', id).maybeSingle();
  return error || !data ? null : toGame(data as unknown as Row);
}

export type WeekView = { date: string; signups: { playerId: string; name: string }[]; teedOff: Set<string>; result: WeeklyResult };

/** One week: who signed up, their 18-hole everyday round at the course that day (if any), and the pot. */
export async function weekView(admin: Admin, g: WeeklyGame, date: string, tees = new Map<string, TeeInfo>()): Promise<WeekView> {
  const { data: su } = await admin.from('club_weekly_signups').select('player_id, players(name)').eq('game_id', g.id).eq('play_date', date).order('created_at');
  const signups = ((su ?? []) as unknown as { player_id: string; players: { name: string } | null }[]).map((x) => ({ playerId: x.player_id, name: x.players?.name ?? 'Player' }));
  const teedOff = new Set<string>();
  const byPlayer = new Map<string, { rp: string; handicap: number | null; teeId: string; startHole: 1 | 10; leftAfter: number | null }>();
  if (signups.length) {
    const { data: teeRows } = await admin.from('tees').select('id').eq('course_id', g.courseId);
    const teeIds = ((teeRows ?? []) as { id: string }[]).map((t) => t.id);
    const { data: rounds } = teeIds.length
      ? await admin.from('casual_rounds').select('id, tee_id, holes, start_hole, created_at').eq('play_date', date).in('tee_id', teeIds).order('created_at')
      : { data: [] };
    const rs = (rounds ?? []) as { id: string; tee_id: string; holes: number; start_hole: 1 | 10 }[];
    if (rs.length) {
      const { data: rps } = await withLeft((x) => admin.from('casual_round_players').select(`id, round_id, player_id, course_handicap${x}` as string)
        .in('round_id', rs.map((r) => r.id)).in('player_id', signups.map((s) => s.playerId)));
      const list = (rps ?? []) as { id: string; round_id: string; player_id: string; course_handicap: number | null; left_after_hole?: number | null }[];
      const sc = list.length ? await allRows((a, b) => admin.from('casual_scores').select('round_player_id').in('round_player_id', list.map((x) => x.id)).order('round_player_id').order('hole').range(a, b)) : [];
      const count = new Map<string, number>();
      for (const x of sc as { round_player_id: string }[]) count.set(x.round_player_id, (count.get(x.round_player_id) ?? 0) + 1);
      const scored = { has: (id: string) => (count.get(id) ?? 0) > 0 };
      for (const x of list) {
        const r = rs.find((y) => y.id === x.round_id)!;
        if (scored.has(x.id)) teedOff.add(x.player_id);
        if (r.holes !== 18) continue;
        const have = byPlayer.get(x.player_id);
        // Two rounds there that day: the one with the most holes scored counts.
        if (!have || (count.get(x.id) ?? 0) > (count.get(have.rp) ?? 0)) byPlayer.set(x.player_id, { rp: x.id, handicap: x.course_handicap, teeId: r.tee_id, startHole: r.start_hole, leftAfter: x.left_after_hole ?? null });
      }
    }
  }
  const rpIds = [...byPlayer.values()].map((x) => x.rp);
  const scores = rpIds.length ? await allRows((a, b) => admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rpIds).order('round_player_id').order('hole').range(a, b)) : [];
  const gross = new Map<string, Map<number, number>>();
  for (const s of scores as { round_player_id: string; hole: number; gross: number }[]) {
    if (!gross.has(s.round_player_id)) gross.set(s.round_player_id, new Map());
    gross.get(s.round_player_id)!.set(s.hole, s.gross);
  }
  for (const v of byPlayer.values()) if (!tees.has(v.teeId)) tees.set(v.teeId, await getTeeInfo(v.teeId, admin));
  const entries: WeeklyEntry[] = signups.map((s) => {
    const v = byPlayer.get(s.playerId);
    if (!v) return { id: s.playerId, name: s.name, handicap: null, holes: [], scores: [] };
    const holes = tees.get(v.teeId)!.holes;
    // Left early: skins on the holes they played; a late score past their last hole isn't counted.
    const order = playOrder(holes, v.startHole);
    return { id: s.playerId, name: s.name, handicap: v.handicap, holes, scores: holes.map((h) => (pastLeft(order, v.leftAfter, h.number) ? null : gross.get(v.rp)?.get(h.number) ?? null)), left: v.leftAfter !== null };
  });
  return { date, signups, teedOff, result: weeklyResults(entries, g) };
}

/** Every week this year with sign-ups, up to today, newest first. */
export async function seasonWeeks(admin: Admin, g: WeeklyGame, today: string): Promise<WeekView[]> {
  const year = today.slice(0, 4);
  const { data } = await admin.from('club_weekly_signups').select('play_date').eq('game_id', g.id).gte('play_date', `${year}-01-01`).lte('play_date', today);
  const dates = [...new Set(((data ?? []) as { play_date: string }[]).map((x) => x.play_date))].sort().reverse();
  const tees = new Map<string, TeeInfo>();
  const out: WeekView[] = [];
  for (const d of dates) out.push(await weekView(admin, g, d, tees));
  return out;
}

/** The club, and whether I'm an active member and an admin of it; null when I can't see its weekly games. */
export async function clubAccess(admin: Admin, clubId: string, player: import('@/lib/auth').PlayerRow) {
  const { isClubAdmin } = await import('@/lib/clubs');
  const { data } = await admin.from('clubs').select('id, name, status, is_tour').eq('id', clubId).maybeSingle();
  const club = data as import('@/lib/clubs').Club | null;
  if (!club || club.status !== 'active') return null;
  const isAdmin = await isClubAdmin(admin, club, player);
  const { data: m } = await admin.from('club_members').select('status').eq('club_id', club.id).eq('player_id', player.id).maybeSingle();
  if (!isAdmin && m?.status !== 'active') return null;
  return { club, isAdmin };
}

/** Courses for the weekly game form, by name. */
export async function courseChoices(admin: Admin): Promise<{ id: string; name: string }[]> {
  let res = await admin.from('courses').select('id, name').is('closed_at', null).order('name');
  if (res.error) res = await admin.from('courses').select('id, name').order('name');
  return (res.data ?? []) as { id: string; name: string }[];
}

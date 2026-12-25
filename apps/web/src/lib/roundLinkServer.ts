import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import type { roundForMe } from '@/lib/casualRoundServer';
import type { ScrambleSettings } from '@/lib/games/scramble';
import { centralToday } from '@/lib/home';
import { storedRound } from '@/lib/leftEarlyServer';
import { followLines, linkOpen, type FollowedRound } from '@/lib/roundFollow';

type Admin = SupabaseClient;
type Round = NonNullable<Awaited<ReturnType<typeof roundForMe>>>;
/** The table isn't on the database yet (before 0121). */
export const noLinksTable = (e: { code?: string } | null) => e?.code === 'PGRST205' || e?.code === '42P01';

/** `token` while others can follow the round. */
export type RoundLinkView = { token: string | null; canTurnOn: boolean };

/** The round's link for someone in it; null before 0121 is on the database, or when it can't be read. */
export async function roundLinkOf(admin: Admin, r: Round, playerId?: string): Promise<RoundLinkView | null> {
  const { data, error } = await admin.from('round_links').select('token').eq('round_id', r.id).maybeSingle();
  if (error) return null;
  const today = linkOpen(r.play_date, centralToday());
  return { token: today ? ((data as { token: string } | null)?.token ?? null) : null, canTurnOn: today && !r.finished_at && r.created_by === playerId };
}

/** What someone with the link sees; null when the link isn't active. */
export async function roundByLink(admin: Admin, token: string): Promise<FollowedRound | null> {
  const { data: link, error } = await admin.from('round_links').select('round_id').eq('token', token).maybeSingle();
  if (noLinksTable(error)) return null;
  if (error) throw new Error(error.message);
  if (!link) return null;
  const { data, error: e2 } = await admin.from('casual_rounds').select('id, created_by, tee_id, play_date, holes, start_hole, finished_at').eq('id', (link as { round_id: string }).round_id).maybeSingle();
  if (e2) throw new Error(e2.message);
  const r = data as Round | null;
  if (!r || !linkOpen(r.play_date, centralToday())) return null;
  const [tee, { data: t }, stored, { data: g }] = await Promise.all([
    getTeeInfo(r.tee_id, admin),
    admin.from('tees').select('courses(name)').eq('id', r.tee_id).maybeSingle(),
    storedRound(admin, r),
    admin.from('casual_round_games').select('id, settings').eq('round_id', r.id).eq('kind', 'scramble').maybeSingle(),
  ]);
  const holes = roundHoles(tee.holes, r.holes, r.start_hole);
  const scramble = g as { id: string; settings: ScrambleSettings } | null;
  const { data: ts } = scramble ? await admin.from('casual_game_scores').select('team, hole, score').eq('game_id', scramble.id) : { data: [] };
  const team = (ts ?? []) as { team: number; hole: number; score: number }[];
  const teams = scramble?.settings.teams.map((x, i) => ({
    name: x.members.map((m) => m.name).join(' & ') || x.name,
    scores: holes.map((h) => team.find((s) => s.team === i && s.hole === h.number)?.score ?? null),
  }));
  const { hole, lines } = followLines({ holes, order: stored.order, players: stored.players, scores: stored.scores, teams });
  return {
    course: (t as unknown as { courses: { name: string } | null } | null)?.courses?.name ?? 'Course',
    date: r.play_date, finished: !!r.finished_at, hole: r.finished_at ? null : hole,
    holes: holes.map((h) => ({ number: h.number, par: h.par })), lines,
  };
}

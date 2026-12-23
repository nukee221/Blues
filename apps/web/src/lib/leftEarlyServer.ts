import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import type { roundForMe } from '@/lib/casualRoundServer';
import { inScramble, playOrder, roundCompletion, scrambleComplete, type Completion, type RoundPlayerState } from '@/lib/roundCompletion';

type Admin = SupabaseClient;
type Round = NonNullable<Awaited<ReturnType<typeof roundForMe>>>;
type Asked = PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Ask with the Left early column (0120), and without it on a database that doesn't have it yet. */
export async function withLeft(ask: (extra: string) => Asked): Promise<{ data: unknown; error: { message: string } | null }> {
  const r = await ask(', left_after_hole');
  return r.error && /left_after_hole/.test(r.error.message) ? ask('') : r;
}

export type StoredRound = { holes: number[]; order: number[]; players: RoundPlayerState[]; scores: Record<string, (number | null)[]>; games: { kind: string; settings: unknown }[]; completion: Completion };

/** What the database holds for a round right now: who is playing, the scores, the games and what is missing. A failed read stops the action. */
export async function storedRound(admin: Admin, r: Round): Promise<StoredRound> {
  const [tee, rps, gm] = await Promise.all([
    getTeeInfo(r.tee_id, admin),
    withLeft((x) => admin.from('casual_round_players').select(`id, player_id, guest_name${x}` as string).eq('round_id', r.id).order('position')),
    admin.from('casual_round_games').select('id, kind, settings').eq('round_id', r.id),
  ]);
  const failed = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
  failed(rps.error);
  failed(gm.error);
  const rows = (rps.data ?? []) as { id: string; player_id: string | null; guest_name: string | null; left_after_hole?: number | null }[];
  const games = (gm.data ?? []) as { id: string; kind: string; settings: unknown }[];
  const scr = games.find((g) => g.kind === 'scramble');
  const ids = rows.map((x) => x.player_id).filter((x): x is string => !!x);
  const [ppl, sc, ss] = await Promise.all([
    ids.length ? admin.from('players').select('id, name').in('id', ids) : Promise.resolve({ data: [], error: null }),
    rows.length ? admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rows.map((x) => x.id)) : Promise.resolve({ data: [], error: null }),
    scr ? admin.from('casual_game_scores').select('team, hole, score').eq('game_id', scr.id) : Promise.resolve({ data: [], error: null }),
  ]);
  failed(ppl.error);
  failed(sc.error);
  failed(ss.error);
  const nameOf = new Map(((ppl.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const list = roundHoles(tee.holes, r.holes, r.start_hole);
  const holes = list.map((h) => h.number);
  const order = playOrder(list, r.start_hole);
  const players = rows.map((x): RoundPlayerState => ({ id: x.id, name: x.player_id ? (nameOf.get(x.player_id) ?? 'Player') : (x.guest_name ?? 'Guest'), leftAfter: x.left_after_hole ?? null }));
  const scores: Record<string, (number | null)[]> = Object.fromEntries(players.map((p) => [p.id, holes.map(() => null)]));
  for (const s of (sc.data ?? []) as { round_player_id: string; hole: number; gross: number }[]) {
    const i = holes.indexOf(s.hole);
    if (i >= 0) scores[s.round_player_id]![i] = s.gross;
  }
  const team: Record<number, { score: (number | null)[] }> = {};
  for (const x of (ss.data ?? []) as { team: number; hole: number; score: number }[]) {
    const i = holes.indexOf(x.hole);
    if (i >= 0) (team[x.team] ??= { score: holes.map(() => null) }).score[i] = x.score;
  }
  const teams = (scr?.settings as { teams?: unknown[] } | undefined)?.teams?.length ?? 0;
  return { holes, order, players, scores, games, completion: roundCompletion({ holes, order, players, scores, scrambleDone: scrambleComplete(teams, holes.length, team) }) };
}

/** Setting up or changing a game: a whole-group game would include whoever left; a scramble can't have them on a team. */
export async function checkGameGroup(admin: Admin, roundId: string, kind: string, settings?: unknown): Promise<void> {
  const { data, error } = await withLeft((x) => admin.from('casual_round_players').select(`id${x}` as string).eq('round_id', roundId));
  if (error) throw new Error(error.message);
  const gone = ((data ?? []) as { id: string; left_after_hole?: number | null }[]).filter((x) => x.left_after_hole != null);
  if (!gone.length) return;
  if (kind !== 'scramble') throw new ActionError(ACT.invalid, 'Someone in this group left early, so a game for the whole group can’t be set up or changed');
  if (gone.some((x) => inScramble(settings, x.id))) throw new ActionError(ACT.invalid, 'A player who left early can’t be on a scramble team');
}

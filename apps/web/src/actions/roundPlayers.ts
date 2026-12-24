'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getTeeInfo } from '@/lib/courses';
import { mixedTeeHandicap, roundHoles } from '@/lib/casualRound';
import { roundForMe } from '@/lib/casualRoundServer';
import { storedRound } from '@/lib/leftEarlyServer';
import { GAME_NAMES, gameWith } from '@/lib/roundCompletion';

type Admin = ReturnType<typeof createAdminClient>;
type Round = NonNullable<Awaited<ReturnType<typeof roundForMe>>>;

const NOT_ON = 'Editing the group isn’t switched on yet (database update 0090)';
const LEFT_NOT_ON = 'Left early isn’t switched on yet (database update 0120)';

/** The round, for anyone in it, while it's being played. */
async function openRound(admin: Admin, roundId: string, playerId: string): Promise<Round> {
  if (!z.string().uuid().safeParse(roundId).success) throw new ActionError(ACT.notFound, 'Round not found');
  const r = await roundForMe(admin, roundId, playerId);
  if (!r) throw new ActionError(ACT.notFound, 'Round not found');
  if (r.finished_at) throw new ActionError(ACT.invalid, 'This round is finished. Reopen it to change the group');
  return r;
}

/** A tee on the round's course with a full card for the round's holes. */
async function courseTee(admin: Admin, r: Round, teeId: string) {
  const [own, group] = await Promise.all([getTeeInfo(teeId, admin).catch(() => null), getTeeInfo(r.tee_id, admin)]);
  const { data: rows } = await admin.from('tees').select('id, course_id').in('id', [teeId, r.tee_id]);
  const course = new Map(((rows ?? []) as { id: string; course_id: string }[]).map((x) => [x.id, x.course_id]));
  if (!own || course.get(teeId) !== course.get(r.tee_id)) throw new ActionError(ACT.teeNotInCourse, 'That tee isn’t on this course');
  const ownHoles = roundHoles(own.holes, r.holes, r.start_hole);
  const groupHoles = roundHoles(group.holes, r.holes, r.start_hole);
  if (ownHoles.length !== groupHoles.length) throw new ActionError(ACT.invalid, 'That tee doesn’t have a full scorecard');
  const sum = (hs: { par: number }[]) => hs.reduce((a, h) => a + h.par, 0);
  return { own, ownPar: sum(ownHoles), groupPar: sum(groupHoles) };
}

async function handicapFor(admin: Admin, r: Round, playerId: string | null, teeId: string | null): Promise<number | null> {
  if (!playerId) return null;
  const { data } = await admin.from('players').select('handicap_index').eq('id', playerId).maybeSingle();
  const hi = (data as { handicap_index: number | string | null } | null)?.handicap_index;
  const idx = hi === null || hi === undefined ? null : Number(hi);
  const t = await courseTee(admin, r, teeId ?? r.tee_id);
  return mixedTeeHandicap(idx, { ...t.own, holeCount: t.own.holes.length }, t.ownPar, t.groupPar, r.holes);
}

const addSchema = z.object({
  playerId: z.string().uuid().nullable().default(null),
  guest: z.string().trim().min(1).max(60).nullable().default(null),
  teeId: z.string().uuid().nullable().default(null),
});

/** Add a tour player (tour players only) or a guest by name; up to 5 in a group. */
export async function addRoundPlayer(roundId: string, input: z.input<typeof addSchema>): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const p = addSchema.parse(input);
    if (!p.playerId === !p.guest) throw new ActionError(ACT.invalid, 'Pick a player or type a guest’s name');
    const admin = createAdminClient();
    const r = await openRound(admin, roundId, player.id);
    const { data: rps } = await admin.from('casual_round_players').select('player_id, position').eq('round_id', roundId);
    const rows = (rps ?? []) as { player_id: string | null; position: number }[];
    if (rows.length >= 5) throw new ActionError(ACT.invalid, 'Up to 5 players in a group');
    if (p.playerId) {
      if (!player.on_tour) throw new ActionError(ACT.notOnTour, 'Add your friends by name');
      if (rows.some((x) => x.player_id === p.playerId)) throw new ActionError(ACT.duplicatePlayer, 'Already in this group');
      const { data: other } = await admin.from('players').select('id, on_tour').eq('id', p.playerId).maybeSingle();
      if (!(other as { on_tour: boolean } | null)?.on_tour) throw new ActionError(ACT.notFound, 'Player not found');
    }
    const teeId = p.teeId && p.teeId !== r.tee_id ? p.teeId : null;
    const ch = await handicapFor(admin, r, p.playerId, teeId);
    if (teeId) await courseTee(admin, r, teeId);
    const row: Record<string, unknown> = { round_id: roundId, player_id: p.playerId, guest_name: p.playerId ? null : p.guest, course_handicap: ch, position: Math.max(-1, ...rows.map((x) => x.position)) + 1 };
    if (teeId) row.tee_id = teeId;
    const { error } = await admin.from('casual_round_players').insert(row);
    if (error) throw new Error(/tee_id/.test(error.message) ? NOT_ON : error.message);
    return null;
  });
}

/** Remove someone from the group, with their scores (the page asks first). Not while a game has them in it. */
export async function removeRoundPlayer(roundId: string, roundPlayerId: string): Promise<ActionResult<{ scores: number }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    await openRound(admin, roundId, player.id);
    const rpId = z.string().uuid().parse(roundPlayerId);
    const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', roundId);
    const ids = ((rps ?? []) as { id: string }[]).map((x) => x.id);
    if (!ids.includes(rpId)) throw new ActionError(ACT.notFound, 'Not in this group');
    if (ids.length <= 1) throw new ActionError(ACT.invalid, 'A round needs at least one player. Delete the round instead');
    const { data: games } = await admin.from('casual_round_games').select('kind, settings').eq('round_id', roundId);
    const inGame = ((games ?? []) as { kind: string; settings: unknown }[]).find((g) => JSON.stringify(g.settings ?? {}).includes(rpId));
    if (inGame) throw new ActionError(ACT.invalid, `They’re in the ${GAME_NAMES[inGame.kind] ?? inGame.kind} game. Change or end that game first`);
    const { count } = await admin.from('casual_scores').select('hole', { count: 'exact', head: true }).eq('round_player_id', rpId);
    const { error } = await admin.from('casual_round_players').delete().eq('id', rpId); // their scores go with them
    if (error) throw new Error(error.message);
    return { scores: count ?? 0 };
  });
}

/** Play from another tee: their course handicap is worked out again from their own tee (mixed tees, par adjusted). */
export async function setRoundPlayerTee(roundId: string, roundPlayerId: string, teeId: string): Promise<ActionResult<{ courseHandicap: number | null }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await openRound(admin, roundId, player.id);
    const rpId = z.string().uuid().parse(roundPlayerId);
    const tee = z.string().uuid().parse(teeId);
    const { data: rp } = await admin.from('casual_round_players').select('id, player_id').eq('id', rpId).eq('round_id', roundId).maybeSingle();
    if (!rp) throw new ActionError(ACT.notFound, 'Not in this group');
    const own = tee === r.tee_id ? null : tee;
    const ch = await handicapFor(admin, r, (rp as { player_id: string | null }).player_id, own);
    if (own) await courseTee(admin, r, own);
    const { error } = await admin.from('casual_round_players').update({ tee_id: own, course_handicap: ch }).eq('id', rpId);
    if (error) throw new Error(/tee_id/.test(error.message) ? NOT_ON : error.message);
    return { courseHandicap: ch };
  });
}

/** Left early (0120, HQ #34): only the player who started the round, while it's being played. */
async function ownRound(admin: Admin, roundId: string, playerId: string): Promise<Round> {
  const r = await openRound(admin, roundId, playerId);
  if (r.created_by !== playerId) throw new ActionError(ACT.invalid, 'Only the person who started the round can do this');
  return r;
}

async function setLeft(admin: Admin, roundId: string, rpId: string, left: { left_after_hole: number; left_at: string; left_by: string } | null): Promise<void> {
  const { data, error } = await admin.from('casual_round_players').update(left ?? { left_after_hole: null, left_at: null, left_by: null })
    .eq('id', rpId).eq('round_id', roundId).select('id');
  if (error) {
    if (/left_a(fter_hole|t)|left_by/.test(error.message)) throw new ActionError(ACT.invalid, LEFT_NOT_ON);
    throw new Error(error.message);
  }
  if (!data?.length) throw new ActionError(ACT.notFound, 'Not in this group');
}

/**
 * Mark a player as gone after a hole, so the others can finish and the pace moves on. Changes no score. Marking again
 * changes the hole. Not while they are in a side game (Stephen, Dec 22: money rules later).
 */
export async function markLeftEarly(roundId: string, roundPlayerId: string, lastHole: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await ownRound(admin, roundId, player.id);
    const rpId = z.string().uuid().parse(roundPlayerId);
    const st = await storedRound(admin, r);
    const p = st.players.find((x) => x.id === rpId);
    if (!p) throw new ActionError(ACT.notFound, 'Not in this group');
    const at = st.order.indexOf(lastHole);
    if (at < 0) throw new ActionError(ACT.invalid, 'That hole isn’t in this round');
    const scored = st.order.filter((h) => st.scores[rpId]![st.holes.indexOf(h)] !== null);
    const last = scored.at(-1);
    if (last === undefined) throw new ActionError(ACT.noScores, `${p.name} has no scores yet. Use Remove instead`, [p.name]);
    if (at === st.order.length - 1) throw new ActionError(ACT.invalid, 'After the last hole, the round is over. Choose an earlier hole');
    if (st.order.indexOf(last) > at) throw new ActionError(ACT.laterScore, `${p.name} has a score on ${last}. Choose ${last} or later`, [p.name, String(last)]);
    const game = gameWith(st.games, rpId);
    if (game) throw new ActionError(ACT.inGame, `${p.name} is in the ${game} game. Change or end that game first`, [p.name, game]);
    await setLeft(admin, roundId, rpId, { left_after_hole: lastHole, left_at: new Date().toISOString(), left_by: player.id });
    return null;
  });
}

/** Back in the round: the mark goes, every score stays. */
export async function undoLeftEarly(roundId: string, roundPlayerId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const admin = createAdminClient();
    await ownRound(admin, roundId, player.id);
    await setLeft(admin, roundId, z.string().uuid().parse(roundPlayerId), null);
    return null;
  });
}

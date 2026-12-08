'use server';
import bcrypt from 'bcryptjs';
import { lockInHandicaps } from '@/lib/handicapSnapshot';
import { maxOnHole, maxScoreLabel } from '@/lib/maxScore';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerClient } from '@/lib/supabase/server';
import { normalizeCode } from '@/lib/codes';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { loadCard, roundOf, type CardData } from '@/lib/cardData';
import { cardCompletion } from '@/lib/cardCompletion';
import { verifyPlayerPin } from '@/lib/pinCheck';
import { SG, type SignRole } from '@/lib/signingCodes';
import { cardDecidesMatch, clearBracketForReopen, finalizeForGroup } from '@/lib/bracketCore';
import { noteRoundFinished } from '@/lib/followNotes';
import { validInk } from '@/lib/signatureInk';
import { forceLockCore } from '@/lib/forceLockServer';

/**
 * Two-person card signing. The scorer (groups.scorer_player_id) and an attester (another
 * player in the group; in match rounds the scorer's opponent) each sign with their own
 * 4-digit PIN, from any device holding the group code. The card locks when both roles
 * are signed (sign_card, one transaction); a locked card's scores change only through
 * the commissioner (admin_edit_score, audited). See supabase/migrations/0004.
 */

const PIN_RE = /^\d{4}$/;
const BCRYPT_COST = 10;

const pinSchema = z.string().regex(PIN_RE, 'PIN must be exactly 4 digits');
const roleSchema = z.enum(['scorer', 'attest'], 'Role must be scorer or attest');
const uuid = z.string().uuid('Invalid id');

type Admin = ReturnType<typeof createAdminClient>;
type Group = { id: string; round_id: string; start_hole: number; scorer_player_id: string | null; locked: boolean; signed_at: string | null };
const GROUP_COLS = 'id, round_id, start_hole, scorer_player_id, locked, signed_at';

/** Map the SQLSTATEs raised by the 0004 functions to signing codes. */
function rpcError(e: { code?: string; message: string }): Error {
  switch (e.code) {
    case 'HGLCK':
      return new ActionError(SG.locked, 'Card is already signed');
    case 'HGNFD':
      return new ActionError(SG.notFound, 'Group not found');
    case 'HGNIG':
      return new ActionError(SG.notInGroup, 'That player is not in this group');
    case 'HGROL':
      return new ActionError(SG.notGroupScorer, 'Only the group’s scorer signs as scorer');
    case 'HGSAM':
      return new ActionError(SG.sameAsScorer, 'The attester must be a different player from the scorer');
    case 'HGNLK':
      return new ActionError(SG.notSigned, 'This card has no signatures to reopen');
    case '23505':
      return new ActionError(SG.alreadySigned, 'Another player already signed that role');
    default:
      return new Error(e.message);
  }
}

async function groupBy(admin: Admin, column: 'code' | 'id', value: string): Promise<Group> {
  const { data, error } = await admin.from('groups').select(GROUP_COLS).eq(column, value).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(SG.notFound, column === 'code' ? 'No group has that code' : 'Group not found');
  return data as Group;
}

/**
 * Who may sign which role, and whether the card is complete. Same rules for players
 * (signCard) and the commissioner (adminSignCard). Checks run in order: locked, member,
 * withdrawn, role, opponent (match), completeness.
 */
async function checkSignable(admin: Admin, group: Group, playerId: string, role: SignRole): Promise<CardData> {
  if (group.locked || group.signed_at) throw new ActionError(SG.locked, 'Card is already signed');
  const card = await loadCard(admin, group);
  const signer = card.players.find((p) => p.id === playerId);
  if (!signer) throw new ActionError(SG.notInGroup, 'That player is not in this group');
  if (signer.withdrawn) throw new ActionError(SG.withdrawn, 'A withdrawn player cannot sign this card');
  const scorer = group.scorer_player_id;
  const signedOther = card.signatures.find((s) => s.playerId === playerId && s.role !== role);
  if (role === 'scorer') {
    if (!scorer) throw new ActionError(SG.noScorer, 'This group has no scorer yet');
    if (playerId !== scorer) throw new ActionError(SG.notGroupScorer, 'Only the group’s scorer signs as scorer');
    if (signedOther) throw new ActionError(SG.sameAsScorer, 'The scorer and the attester must be different players');
  } else {
    if (playerId === scorer || signedOther) {
      throw new ActionError(SG.sameAsScorer, 'The attester must be a different player from the scorer');
    }
    if (card.round.kind === 'match') {
      if (!scorer) throw new ActionError(SG.noScorer, 'This group has no scorer yet, so there is no opponent to attest');
      // Two-player match: the opponent is the other player. Team match: any player on the other side.
      const sides = card.event.sides;
      const opponents = sides && sides.length === 2
        ? (sides.find((s) => !s.playerIds.includes(scorer))?.playerIds ?? [])
        : card.players.length === 2 ? card.players.filter((p) => p.id !== scorer).map((p) => p.id) : [];
      if (!opponents.includes(playerId)) throw new ActionError(SG.notOpponent, 'In match play the opponent attests the card');
    }
  }
  const taken = card.signatures.find((s) => s.role === role);
  if (taken && taken.playerId !== playerId) throw new ActionError(SG.alreadySigned, `${taken.name} already signed`);
  const done = cardCompletion({
    kind: card.round.kind,
    players: card.players,
    holes: card.holes,
    scores: card.scores,
    startHole: group.start_hole,
    matchStrokes: card.event.matchStrokes,
    sides: card.event.sides,
    allowHalve: card.event.allowHalve,
    ryder: card.event.ryder,
  });
  if (!done.complete) throw new ActionError(done.code, done.message);
  return card;
}

/** Logged-in player sets or changes their own 4-digit signing PIN. */
export async function setPin(pin: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const p = pinSchema.parse(pin);
    const hash = await bcrypt.hash(p, BCRYPT_COST);
    // The user's own client: RLS (players_update_own + the pin_hash column grant) limits this to their row.
    const supabase = await createServerClient();
    const { data, error } = await supabase.from('players').update({ pin_hash: hash }).eq('id', player.id).select('id');
    if (error) throw new Error(error.message);
    if ((data ?? []).length !== 1) throw new ActionError(SG.notFound, 'Your player record was not found');
    return null;
  });
}

/**
 * Sign a card as `role` with `playerId`'s PIN, then their handwritten signature (`ink`, 0051: required).
 * No login: the group code opens the card, the PIN proves who is signing. Five wrong PINs in ten minutes
 * block that player for ten minutes from the fifth (pin_locked), even for a correct PIN.
 */
export async function signCard(code: string, playerId: string, pin: string, role: SignRole, ink: string): Promise<ActionResult<{ locked: boolean }>> {
  return toResult(async () => {
    const c = normalizeCode(code);
    if (!c) throw new ActionError(SG.invalid, 'That is not a valid code');
    const pid = uuid.parse(playerId);
    const r = roleSchema.parse(role);
    const p = pinSchema.parse(pin);
    if (!validInk(ink)) throw new ActionError(SG.invalid, 'Sign with your finger in the box first');
    const admin = createAdminClient();
    const group = await groupBy(admin, 'code', c);
    await checkSignable(admin, group, pid, r);

    await verifyPlayerPin(admin, pid, p);

    const { data: locked, error } = await admin.rpc('sign_card', { p_group: group.id, p_player: pid, p_role: r });
    if (error) throw rpcError(error);
    // The signature itself goes with the row just written (best effort: the PIN has already signed the card).
    const { error: inkErr } = await admin.from('signatures').update({ ink }).eq('group_id', group.id).eq('role', r).eq('player_id', pid);
    if (inkErr) console.error('[signCard] signature ink not saved', inkErr.message);
    // A locked bracket match card records the winner (best effort; never fails the signature).
    if (locked === true) {
      await finalizeForGroup(admin, group.id, null);
      await noteRoundFinished(admin, group.id);
    }
    return { locked: locked === true };
  });
}

/** Commissioner signs for a player (no PIN, e.g. no PIN set). Same role and completeness rules; audited. */
export async function adminSignCard(groupId: string, playerId: string, role: SignRole): Promise<ActionResult<{ locked: boolean }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const gid = uuid.parse(groupId);
    const pid = uuid.parse(playerId);
    const r = roleSchema.parse(role);
    const admin = createAdminClient();
    const group = await groupBy(admin, 'id', gid);
    await checkSignable(admin, group, pid, r);
    const { data: locked, error } = await admin.rpc('admin_sign_card', { p_group: gid, p_player: pid, p_role: r, p_actor: player.id });
    if (error) throw rpcError(error);
    if (locked === true) {
      await finalizeForGroup(admin, gid, player.id);
      await noteRoundFinished(admin, gid);
    }
    return { locked: locked === true };
  });
}

/**
 * Commissioner: unlock a signed card, clear its signatures; audit row with the reason. A
 * bracket match card whose winner already plays (or won) the next match is refused
 * ('next_match_started'); otherwise reopening it also clears the recorded winner and result.
 */
export async function reopenCard(groupId: string, reason: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const gid = uuid.parse(groupId);
    const why = z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500).parse(reason);
    const admin = createAdminClient();
    // Bracket first: a failure after this leaves a locked card that can be finalized again.
    await clearBracketForReopen(admin, gid, player.id);
    const { error } = await admin.rpc('reopen_card', { p_group: gid, p_actor: player.id, p_reason: why });
    if (error) throw rpcError(error);
    return null;
  });
}

/** Commissioner: set one gross, locked card or not; audit row with before/after. */
/** The event's maximum score per hole (0046): refuse a score above it, with the reason. */
function checkMax(card: Awaited<ReturnType<typeof loadCard>>, playerId: string, hole: number, gross: number) {
  const rule = card.event.maxScore ?? null;
  const h = card.holes.find((x) => x.number === (hole > 18 ? ((hole - 1) % 18) + 1 : hole));
  const p = card.players.find((x) => x.id === playerId);
  const cap = h ? maxOnHole(rule, h.par, h.strokeIndex, p?.playingHandicap ?? null, card.holes.length) : null;
  if (cap != null && gross > cap) throw new ActionError(SG.invalid, `${maxScoreLabel(rule)}: ${p?.name ?? 'this player'} can score at most ${cap} on hole ${hole}`);
}

export async function adminEditScore(groupId: string, playerId: string, hole: number, gross: number): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const gid = uuid.parse(groupId);
    const pid = uuid.parse(playerId);
    const h = z.number().int('Hole must be a whole number').min(1, 'Hole must be 1–36').max(36, 'Hole must be 1–36').parse(hole);
    const g = z.number().int('Gross must be a whole number').min(1, 'Gross must be 1–15').max(15, 'Gross must be 1–15').parse(gross);
    const admin = createAdminClient();
    const group = await groupBy(admin, 'id', gid);
    // Scores typed before the tee sheet went out: lock in the round's handicaps first, or net would be gross.
    await lockInHandicaps(admin, group.round_id);
    const card = await loadCard(admin, group);
    if (!card.players.some((p) => p.id === pid)) throw new ActionError(SG.notInGroup, 'That player is not in this group');
    if (h > 18 && card.round.kind !== 'match') throw new ActionError(SG.invalid, 'Extra holes are for match play only');
    if (!card.holes.some((x) => x.number === (h > 18 ? ((h - 1) % 18) + 1 : h))) throw new ActionError(SG.invalid, 'That hole is not on this tee');
    if (card.round.kind === 'match' && (await cardDecidesMatch(admin, gid))) {
      throw new ActionError(SG.matchDecided, 'This match’s result is recorded in the bracket; reopen the card to change a score');
    }
    checkMax(card, pid, h, g);
    const { error } = await admin.rpc('admin_edit_score', { p_group: gid, p_player: pid, p_hole: h, p_gross: g, p_actor: player.id });
    if (error) throw rpcError(error);
    return null;
  });
}

/**
 * Commissioner: mark a play-in (stroke round) player withdrawn / no-show, or undo it. A
 * withdrawn player is ignored by card completeness, cannot keep score or sign, shows as WD
 * on the leaderboard and never advances. Refused on a signed card (reopen it first). The
 * change clears the card's signatures (0007 trigger); withdrawing the scorer frees the
 * scorer role and phone so another player can claim it. Audited on the group.
 */
export async function setGroupPlayerWithdrawn(groupId: string, playerId: string, withdrawn: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const gid = uuid.parse(groupId);
    const pid = uuid.parse(playerId);
    const wd = z.boolean('Withdrawn must be true or false').parse(withdrawn);
    const admin = createAdminClient();
    const group = await groupBy(admin, 'id', gid);
    if (group.locked || group.signed_at) throw new ActionError(SG.locked, 'Card is signed; reopen it first');
    const round = await roundOf(admin, group.round_id);
    if (round.kind !== 'stroke') {
      throw new ActionError(SG.invalid, 'Withdrawals are for stroke rounds; in match play award a forfeit');
    }
    const { data: member, error: memberError } = await admin
      .from('group_players')
      .select('id, withdrawn')
      .eq('group_id', gid)
      .eq('player_id', pid)
      .maybeSingle();
    if (memberError) throw new Error(memberError.message);
    if (!member) throw new ActionError(SG.notInGroup, 'That player is not in this group');
    const was = (member as { withdrawn: boolean | null }).withdrawn === true;
    if (was === wd) return null;

    const { error } = await admin.from('group_players').update({ withdrawn: wd }).eq('id', (member as { id: string }).id);
    if (error) throw rpcError(error);
    if (wd && group.scorer_player_id === pid) {
      const { error: scorerError } = await admin
        .from('groups')
        .update({ scorer_player_id: null, scorer_device_token: null, scorer_self_claimed: false })
        .eq('id', gid);
      if (scorerError) throw rpcError(scorerError);
    }
    // The trigger clears them too; explicit so the rule holds whatever the write path.
    const { error: sigError } = await admin.from('signatures').delete().eq('group_id', gid);
    if (sigError) throw new Error(sigError.message);

    const { error: auditError } = await admin.from('audit_log').insert({
      actor_player_id: player.id,
      entity: 'group',
      entity_id: gid,
      before: { player_id: pid, withdrawn: was },
      after: { action: 'withdraw', player_id: pid, withdrawn: wd },
    });
    if (auditError) throw new Error(auditError.message);
    return null;
  });
}

const sheetEntry = z.object({
  playerId: z.string().uuid(),
  hole: z.number().int().min(1).max(18),
  gross: z.number().int('Gross must be a whole number').min(1, 'Gross must be 1–15').max(15, 'Gross must be 1–15'),
});

/**
 * Commissioner score sheet: save many grosses of one card at once (e.g. a paper card typed in).
 * Each changed score goes through admin_edit_score, so every change is audited like a single edit.
 * Holes 1–18 only; match cards whose result is recorded are refused (reopen first).
 */
export async function adminSaveCardScores(groupId: string, entries: { playerId: string; hole: number; gross: number }[]): Promise<ActionResult<{ saved: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const gid = uuid.parse(groupId);
    const list = z.array(sheetEntry).max(200).parse(entries);
    const admin = createAdminClient();
    const group = await groupBy(admin, 'id', gid);
    // Scores typed before the tee sheet went out: lock in the round's handicaps first, or net would be gross.
    await lockInHandicaps(admin, group.round_id);
    const card = await loadCard(admin, group);
    const inGroup = new Set(card.players.map((p) => p.id));
    const holes = new Set(card.holes.map((h) => h.number));
    for (const e of list) {
      if (!inGroup.has(e.playerId)) throw new ActionError(SG.notInGroup, 'That player is not in this group');
      if (!holes.has(e.hole)) throw new ActionError(SG.invalid, `Hole ${e.hole} is not on this tee`);
      checkMax(card, e.playerId, e.hole, e.gross);
    }
    if (card.round.kind === 'match' && (await cardDecidesMatch(admin, gid))) {
      throw new ActionError(SG.matchDecided, 'This match’s result is recorded in the bracket; reopen the card to change a score');
    }
    let saved = 0;
    for (const e of list) {
      const current = card.scores[e.playerId]?.[card.holes.findIndex((h) => h.number === e.hole)] ?? null;
      if (current === e.gross) continue;
      const { error } = await admin.rpc('admin_edit_score', { p_group: gid, p_player: e.playerId, p_hole: e.hole, p_gross: e.gross, p_actor: player.id });
      if (error) throw rpcError(error);
      saved += 1;
    }
    return { saved };
  });
}

/** Commissioner: lock in a round's missing handicaps now (scores typed before the tee sheet was sent). */
export async function lockRoundHandicaps(roundId: string): Promise<ActionResult<{ locked: number; noIndex: string[] }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(roundId);
    const admin = createAdminClient();
    const r = await lockInHandicaps(admin, id);
    if (r.locked) await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'round', entity_id: id, before: null, after: { action: 'lock_in_handicaps', locked: r.locked } });
    return r;
  });
}

/** Commissioner override: lock a card without signatures; reason logged (see lib/forceLockServer). */
export async function forceLockCard(groupId: string, reason: string, withdraw: string[]): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    await forceLockCore(createAdminClient(), player.id, groupId, reason, withdraw);
    return null;
  });
}

import 'server-only';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ActionError } from '@/lib/actionResult';
import { SG } from '@/lib/signingCodes';
import { loadCard } from '@/lib/cardData';
import { missingHoles } from '@/lib/forceLock';
import { finalizeForGroup } from '@/lib/bracketCore';
import { noteRoundFinished } from '@/lib/followNotes';

const uuid = z.string().uuid('Invalid id');

/**
 * Commissioner override: lock a card without signatures (players left, phone died). A reason is required and logged.
 * Players still in with missing holes are either marked withdrawn (`withdraw`, stroke rounds only) or counted as
 * they are. Signatures already given stay.
 */
export async function forceLockCore(admin: SupabaseClient, actor: string, groupId: string, reason: string, withdraw: string[]): Promise<void> {
  const gid = uuid.parse(groupId);
  const why = z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500).parse(reason);
  const wds = z.array(uuid).max(20).parse(withdraw);
  const { data: g, error: ge } = await admin.from('groups').select('id, round_id, start_hole, scorer_player_id, locked, signed_at').eq('id', gid).maybeSingle();
  if (ge) throw new Error(ge.message);
  if (!g) throw new ActionError(SG.notFound, 'Group not found');
  const group = g as { id: string; round_id: string; start_hole: number; scorer_player_id: string | null; locked: boolean; signed_at: string | null };
  if (group.locked || group.signed_at) throw new ActionError(SG.locked, 'Card is already signed');
  const card = await loadCard(admin, group);
  const missing = missingHoles(card);
  if (wds.length && card.round.kind !== 'stroke') throw new ActionError(SG.invalid, 'Withdrawals are for stroke rounds; in match play award a forfeit');
  if (wds.some((id) => !missing.some((m) => m.playerId === id))) throw new ActionError(SG.invalid, 'Only a player with missing holes can be marked withdrawn here');
  if (wds.length) {
    const { error } = await admin.from('group_players').update({ withdrawn: true }).eq('group_id', gid).in('player_id', wds);
    if (error) throw new Error(error.message);
    if (group.scorer_player_id && wds.includes(group.scorer_player_id)) {
      const { error: e2 } = await admin.from('groups').update({ scorer_player_id: null, scorer_device_token: null, scorer_self_claimed: false }).eq('id', gid);
      if (e2) throw new Error(e2.message);
    }
  }
  const { data: sigs } = await admin.from('signatures').select('player_id, role').eq('group_id', gid);
  const { error } = await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', gid);
  if (error) throw new Error(error.message);
  const { error: auditError } = await admin.from('audit_log').insert({
    actor_player_id: actor, entity: 'group', entity_id: gid,
    before: { locked: false, signatures: sigs ?? [] },
    after: { action: 'force_lock', reason: why, withdrawn: wds, counted_as_is: missing.filter((m) => !wds.includes(m.playerId)).map((m) => ({ player_id: m.playerId, missing: m.holes })) },
  });
  if (auditError) throw new Error(auditError.message);
  await finalizeForGroup(admin, gid, actor);
  await noteRoundFinished(admin, gid);
}


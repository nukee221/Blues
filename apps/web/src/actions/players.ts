'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { handicapUpdatesSchema, playerSchema, type PlayerInput } from '@/lib/playerSchema';

type Admin = ReturnType<typeof createAdminClient>;
const AUDIT_COLS = 'id, name, email, handicap_index, handicap_source, is_commissioner';
type PlayerAuditRow = {
  id: string;
  name: string;
  email: string | null;
  handicap_index: number | string | null;
  handicap_source: string | null;
  is_commissioner: boolean;
};
const auditView = (r: Omit<PlayerAuditRow, 'id'>) => ({
  name: r.name,
  email: r.email,
  handicap_index: r.handicap_index == null ? null : Number(r.handicap_index),
  handicap_source: r.handicap_source,
  is_commissioner: r.is_commissioner,
});

async function audit(admin: Admin, actor: string, playerId: string, before: unknown, after: unknown) {
  const { error } = await admin
    .from('audit_log')
    .insert({ actor_player_id: actor, entity: 'player', entity_id: playerId, before, after });
  if (error) throw new Error(error.message);
}

/** Create or update a player (audited, before/after). Refuses to remove the last commissioner. */
export async function savePlayer(input: PlayerInput): Promise<ActionResult<{ id: string }>> {
  const { player: actor } = await requireCommissioner();
  return toResult(async () => {
    const p = playerSchema.parse(input);
    const admin = createAdminClient();
    const fields = {
      name: p.name,
      email: p.email,
      handicap_index: p.handicapIndex === null ? null : Math.round(p.handicapIndex * 10) / 10,
      // No index yet: no source either.
      handicap_source: p.handicapIndex === null ? null : p.handicapSource,
      is_commissioner: p.isCommissioner,
    };

    if (p.id) {
      const { data: current, error: curErr } = await admin.from('players').select(AUDIT_COLS).eq('id', p.id).maybeSingle();
      if (curErr) throw new Error(curErr.message);
      if (!current) throw new ActionError(ACT.notFound, 'Player not found');
      if (!p.isCommissioner && current.is_commissioner) {
        const { count, error } = await admin
          .from('players')
          .select('id', { count: 'exact', head: true })
          .eq('is_commissioner', true)
          .neq('id', p.id);
        if (error) throw new Error(error.message);
        if (!count) throw new ActionError(ACT.lastCommissioner, 'Cannot remove the last commissioner');
      }
      const { error } = await admin.from('players').update(fields).eq('id', p.id);
      if (error?.code === '23505') throw new ActionError(ACT.invalid, 'That email already belongs to another player');
      if (error) throw new Error(error.message);
      await audit(admin, actor.id, p.id, auditView(current as PlayerAuditRow), { ...auditView(fields), action: 'save_player' });
      return { id: p.id };
    }
    const { data, error } = await admin.from('players').insert(fields).select('id').single();
    if (error?.code === '23505') throw new ActionError(ACT.invalid, 'That email already belongs to another player');
    if (error || !data) throw new Error(error?.message ?? 'Could not create player');
    await audit(admin, actor.id, data.id as string, null, { ...auditView(fields), action: 'create_player' });
    return { id: data.id as string };
  });
}

/** Bulk-set handicap indexes (from the paste preview); one audit row per player changed. */
export async function applyHandicapUpdates(
  updates: { playerId: string; index: number }[],
): Promise<ActionResult<{ updated: number }>> {
  const { player: actor } = await requireCommissioner();
  return toResult(async () => {
    const parsed = handicapUpdatesSchema.parse(updates);
    const admin = createAdminClient();
    const { data: rows, error: readErr } = await admin
      .from('players')
      .select(AUDIT_COLS)
      .in(
        'id',
        parsed.map((u) => u.playerId),
      );
    if (readErr) throw new Error(readErr.message);
    const before = new Map(((rows ?? []) as PlayerAuditRow[]).map((r) => [r.id, r]));
    for (const u of parsed) {
      const index = Math.round(u.index * 10) / 10;
      const { error } = await admin.from('players').update({ handicap_index: index }).eq('id', u.playerId);
      if (error) throw new Error(error.message);
      const prev = before.get(u.playerId);
      await audit(
        admin,
        actor.id,
        u.playerId,
        prev ? auditView(prev) : null,
        prev
          ? { ...auditView(prev), handicap_index: index, action: 'handicap_paste' }
          : { handicap_index: index, action: 'handicap_paste' },
      );
    }
    return { updated: parsed.length };
  });
}

/**
 * Commissioner: two player records that are one person (an import added "David Edwards" next to "Dave Edwards").
 * Everything of `dropId` (scores, cards, points, sign-ups, teams, matches …) moves to `keepId`, then `dropId` is
 * removed; refused with the reason on any clash (0048, one transaction). Logged by the database function.
 */
export async function mergePlayers(keepId: string, dropId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const keep = z.string().uuid().parse(keepId);
    const drop = z.string().uuid().parse(dropId);
    if (keep === drop) throw new ActionError(ACT.invalid, 'Pick the other record of this player');
    const admin = createAdminClient();
    const { data: drp } = await admin.from('players').select('is_commissioner').eq('id', drop).maybeSingle();
    if (!drp) throw new ActionError(ACT.notFound, 'Player not found');
    if (drp.is_commissioner) throw new ActionError(ACT.invalid, 'Keep the commissioner’s record: open that player and merge the other one into it');
    const { error } = await admin.rpc('merge_players', { p_keep: keep, p_drop: drop, p_actor: player.id });
    if (error) {
      if (error.code === 'HGMRG') throw new ActionError(ACT.invalid, error.message.replace(/^merge_\w+: /, '').replace(/^./, (c) => c.toUpperCase()));
      throw new Error(error.message);
    }
    return null;
  });
}

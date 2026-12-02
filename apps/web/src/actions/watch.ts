'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getCurrentSpectator } from '@/lib/spectators';

/** Commissioner: switch the public Watch pages (spectators, no sign-in) on or off. Logged. */
export async function setPublicWatch(on: boolean): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const value = z.boolean().parse(on);
    const admin = createAdminClient();
    const { error } = await admin.from('site_settings').upsert({ id: 1, public_watch: value, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'site_settings', entity_id: null, before: null, after: { public_watch: value } });
    return null;
  });
}

/** The signed-in spectator's followed players (empty when not a spectator). */
export async function getSpectatorFollows(): Promise<ActionResult<string[]>> {
  return toResult(async () => {
    const me = await getCurrentSpectator();
    if (!me) return [];
    const { data, error } = await createAdminClient().from('spectator_follows').select('player_id').eq('spectator_id', me.id);
    if (error) throw new Error(error.message);
    return ((data ?? []) as { player_id: string }[]).map((r) => r.player_id);
  });
}

/** Spectator: follow or unfollow a player (saved to the account; at most 50). */
export async function setSpectatorFollow(playerId: string, on: boolean): Promise<ActionResult<null>> {
  return toResult(async () => {
    const pid = z.string().uuid().parse(playerId);
    const me = await getCurrentSpectator();
    if (!me) throw new ActionError(ACT.invalid, 'Sign in as a spectator first');
    const admin = createAdminClient();
    if (!on) {
      const { error } = await admin.from('spectator_follows').delete().eq('spectator_id', me.id).eq('player_id', pid);
      if (error) throw new Error(error.message);
      return null;
    }
    const { count } = await admin.from('spectator_follows').select('player_id', { count: 'exact', head: true }).eq('spectator_id', me.id);
    if ((count ?? 0) >= 50) throw new ActionError(ACT.invalid, 'You can follow up to 50 players');
    const { error } = await admin.from('spectator_follows').upsert({ spectator_id: me.id, player_id: pid }, { onConflict: 'spectator_id,player_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Commissioner: remove a spectator account (their sign-in and follows go too). Logged. */
export async function removeSpectator(spectatorId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(spectatorId);
    const admin = createAdminClient();
    const { data: sp } = await admin.from('spectators').select('id, user_id, name, email').eq('id', id).maybeSingle();
    if (!sp) throw new ActionError(ACT.notFound, 'Spectator not found');
    // Their sign-in goes first: if that fails, nothing is removed and the commissioner is told.
    if (sp.user_id) {
      const { error: authErr } = await admin.auth.admin.deleteUser(sp.user_id as string);
      if (authErr && !/not.?found/i.test(authErr.message)) throw new Error(`Could not remove their sign-in: ${authErr.message}`);
    }
    const { error } = await admin.from('spectators').delete().eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'spectator', entity_id: id, before: { name: sp.name, email: sp.email }, after: { removed: true } });
    return null;
  });
}

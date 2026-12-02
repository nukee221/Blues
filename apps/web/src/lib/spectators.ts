import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export type SpectatorRow = { id: string; name: string; email: string };

/**
 * Link an auth user to the spectators row with the same email (service role). Used by the sign-in
 * callbacks once linking a player has failed.
 */
export async function linkSpectatorByEmail(admin: SupabaseClient, user: { id: string; email?: string | null }): Promise<boolean> {
  if (!user.email) return false;
  const { data: row } = await admin.from('spectators').select('id, user_id').eq('email', user.email).maybeSingle();
  if (!row) return false;
  if (row.user_id === user.id) return true;
  if (row.user_id) return false;
  const { error } = await admin.from('spectators').update({ user_id: user.id }).eq('id', row.id).is('user_id', null);
  return !error;
}

/** The signed-in spectator (no player row), or null. */
export async function getCurrentSpectator(): Promise<SpectatorRow | null> {
  const { data } = await (await createServerClient()).auth.getUser();
  if (!data.user) return null;
  const { data: row } = await createAdminClient().from('spectators').select('id, name, email').eq('user_id', data.user.id).maybeSingle();
  return (row as SpectatorRow | null) ?? null;
}

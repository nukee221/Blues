import { adminClient } from './env';

const admin = adminClient();

export type FreshPlayer = { id: string; name: string; email: string };

/**
 * A player made for one test, so other tests can't change what it sees (signing in as a shared seed player links its
 * account; their rounds and shares change its counts). Remove it with removePlayer at the end.
 */
export async function freshPlayer(key: string, name: string, onTour = true): Promise<FreshPlayer> {
  const email = `z${key}${Date.now()}@example.test`;
  const { data, error } = await admin.from('players').insert({ name, email, on_tour: onTour }).select('id').single();
  if (error) throw error;
  return { id: data.id as string, name, email };
}

/** Delete a test's player (its rounds, shares, follows and the rest go with it) and its sign-in account. */
export async function removePlayer(p: FreshPlayer): Promise<void> {
  const { data: row } = await admin.from('players').select('user_id').eq('id', p.id).maybeSingle();
  await admin.from('players').delete().eq('id', p.id);
  if (row?.user_id) await admin.auth.admin.deleteUser(row.user_id as string);
}

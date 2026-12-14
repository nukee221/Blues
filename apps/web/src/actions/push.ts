'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { toResult, type ActionResult } from '@/lib/actionResult';

// Phone notifications in the store apps (store apps step 6). A token names one phone's copy of the app; it is never
// logged. Written with the service role, always scoped to the signed-in player.
const token = z.string().trim().min(1, 'No phone token').max(4096, 'Phone token too long');
const platform = z.enum(['ios', 'android']);

/** Save this phone for me. A token another player had (someone else signed in on this phone before) moves to me. */
export async function registerDevice(t: string, p: 'ios' | 'android'): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const row = { token: token.parse(t), platform: platform.parse(p), player_id: player.id, last_seen_at: new Date().toISOString() };
    const { error } = await createAdminClient().from('push_devices').upsert(row, { onConflict: 'token' });
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Forget this phone (sign out in the app). Only my own row; another player's token is left alone. */
export async function unregisterDevice(t: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { error } = await createAdminClient().from('push_devices').delete().eq('token', token.parse(t)).eq('player_id', player.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

const settings = z.object({
  tee: z.boolean(), results: z.boolean(), chat: z.boolean(), follows: z.boolean(), emailTee: z.boolean(), emailResults: z.boolean(),
}).strict();
export type NotifySettings = z.infer<typeof settings>;

/** Me › Notifications: which kinds reach my phone, and whether the tee-time and results emails still come too. */
export async function setNotifySettings(s: NotifySettings): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const v = settings.parse(s);
    const { error } = await createAdminClient().from('players').update({
      notify_tee: v.tee, notify_results: v.results, notify_chat: v.chat, notify_follows: v.follows,
      email_tee: v.emailTee, email_results: v.emailResults,
    }).eq('id', player.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

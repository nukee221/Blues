'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { toResult, type ActionResult } from '@/lib/actionResult';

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

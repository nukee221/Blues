import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/** Whether a commissioner has switched the public Watch pages on (0037). Off if the setting cannot be read. */
export async function watchOpen(): Promise<boolean> {
  const { data, error } = await createAdminClient().from('site_settings').select('public_watch').eq('id', 1).maybeSingle();
  return !error && data?.public_watch === true;
}

'use server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { toResult, type ActionResult } from '@/lib/actionResult';
import { APP_STYLES, STYLE_COOKIE, type AppStyle } from '@/lib/appStyle';

/** Save how the app looks for me (0067), and that I chose it (0096: the iPhone app stops defaulting to Apple style); the cookie carries it to the signed-out and scorecard screens on this phone. */
export async function setAppStyle(style: AppStyle): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const s = z.enum(APP_STYLES).parse(style);
    const { error } = await createAdminClient().from('players').update({ app_style: s, app_style_chosen: true }).eq('id', player.id);
    if (error) throw new Error(error.message);
    (await cookies()).set(STYLE_COOKIE, s, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    return null;
  });
}

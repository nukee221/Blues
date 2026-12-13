'use server';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { allowLoginRequest, clientIp } from '@/lib/loginLimit';

/**
 * The privacy page's contact email, only after a person taps "Show email" (Stephen, 2026-12-13): it is never in the
 * page itself, so robots reading pages for addresses don't find it. A few taps per phone per 10 minutes.
 * PRIVACY_EMAIL overrides the oldest commissioner's email.
 */
export async function privacyContact(): Promise<string | null> {
  const ip = clientIp(await headers());
  if (!allowLoginRequest(ip ? `privacy:${ip}` : null)) return null;
  if (process.env.PRIVACY_EMAIL) return process.env.PRIVACY_EMAIL;
  const { data } = await createAdminClient().from('players').select('email').eq('is_commissioner', true).not('email', 'is', null).order('created_at').limit(1).maybeSingle();
  return (data?.email as string | undefined) ?? null;
}

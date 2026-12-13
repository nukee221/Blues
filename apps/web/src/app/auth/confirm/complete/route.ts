import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createRouteClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { linkPlayerByEmail } from '@/lib/auth';
import { linkSpectatorByEmail } from '@/lib/spectators';
import { browserOriginOf as publicOrigin } from '@/lib/publicOrigin';
import { afterLinkSignIn } from '@/lib/passwordReset';
import { isEmailOtpType } from '../otpType';

/** 303 so a form POST is followed by a GET. A 307 would re-POST, which Mail's in-app browser can mishandle. */
function redirect(origin: string, path: string) {
  return NextResponse.redirect(new URL(path, origin), 303);
}

export async function POST(request: Request) {
  const origin = publicOrigin(request);
  const { supabase, applyCookies } = createRouteClient(request);
  const fail = (error: string) => applyCookies(redirect(origin, `/login?error=${error}`));

  const form = await request.formData();
  const token_hash = String(form.get('token_hash') ?? '');
  const type = String(form.get('type') ?? '');
  if (!token_hash || !isEmailOtpType(type)) return fail('invalid-link');

  await supabase.auth.verifyOtp({ token_hash, type: type as EmailOtpType });
  const { data } = await supabase.auth.getUser();
  // A second tap uses up the one-time token. If the first attempt already
  // set a session cookie, go home instead of showing "invalid or expired".
  if (!data.user) return fail('invalid-link');

  const result = await linkPlayerByEmail(createAdminClient(), data.user);
  if (!result.ok) {
    // Not on the roster: a spectator account (0038) goes to the Watch pages.
    if (await linkSpectatorByEmail(createAdminClient(), data.user)) return applyCookies(redirect(origin, '/watch'));
    await supabase.auth.signOut();
    return fail(result.reason);
  }
  return applyCookies(redirect(origin, await afterLinkSignIn(createAdminClient(), data.user)));
}

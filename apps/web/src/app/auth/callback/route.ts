import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { linkPlayerByEmail } from '@/lib/auth';
import { linkSpectatorByEmail } from '@/lib/spectators';
import { browserOriginOf as publicOrigin } from '@/lib/publicOrigin';
import { afterLinkSignIn } from '@/lib/passwordReset';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = publicOrigin(request);
  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}`, origin));

  const code = searchParams.get('code');
  if (!code) return fail('invalid-link');

  const supabase = await createServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail('invalid-link');

  const { data } = await supabase.auth.getUser();
  if (!data.user) return fail('invalid-link');

  const result = await linkPlayerByEmail(createAdminClient(), data.user);
  if (!result.ok) {
    // Not on the roster: a spectator account (0038) goes to the Watch pages.
    if (await linkSpectatorByEmail(createAdminClient(), data.user)) return NextResponse.redirect(new URL('/watch', origin));
    await supabase.auth.signOut();
    return fail(result.reason);
  }
  return NextResponse.redirect(new URL(await afterLinkSignIn(createAdminClient(), data.user), origin));
}

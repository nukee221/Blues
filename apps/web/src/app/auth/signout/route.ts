import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { browserOriginOf as publicOrigin } from '@/lib/publicOrigin';

/**
 * Log out: ends the Supabase session (clears its cookies) and goes to the sign-in page.
 * POST only, from the Me page's form, so a link or prefetch can never sign someone out.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  // Spectators sign out from the Watch pages and stay there; anything else goes to sign-in.
  const form = await request.formData().catch(() => null);
  const to = form?.get('next') === '/watch' ? '/watch' : '/login';
  return NextResponse.redirect(new URL(to, publicOrigin(request)), { status: 303 });
}

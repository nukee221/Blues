import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { publicOrigin } from '@/lib/publicOrigin';

/**
 * Log out: ends the Supabase session (clears its cookies) and goes to the sign-in page.
 * POST only, from the Me page's form, so a link or prefetch can never sign someone out.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/login', publicOrigin(request)), { status: 303 });
}

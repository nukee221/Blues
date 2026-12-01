import { createServerClient as createSsrClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

/** Cookie-session Supabase client (anon key; RLS applies as the signed-in user). */
export async function createServerClient() {
  const cookieStore = await cookies();
  return createSsrClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component; middleware refreshes the session instead.
        }
      },
    },
  });
}

type AuthCookie = { name: string; value: string; options?: Parameters<NextResponse['cookies']['set']>[2] };

/**
 * Route-handler client that collects session cookies so they can be copied onto
 * a NextResponse.redirect(). cookies().set() on a redirect response is easy to
 * drop, especially after a form POST, which leaves the browser unsigned-in
 * even when verifyOtp / exchangeCodeForSession succeeded.
 */
export function createRouteClient(request: Request) {
  const req = request instanceof NextRequest ? request : new NextRequest(request);
  const pending: AuthCookie[] = [];
  const supabase = createSsrClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach((c) => pending.push(c));
      },
    },
  });
  const applyCookies = (res: NextResponse) => {
    pending.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
    return res;
  };
  return { supabase, applyCookies };
}

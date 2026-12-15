import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isPublicPath } from '@/lib/publicPaths';
import { browserOriginOf as publicOrigin } from '@/lib/publicOrigin';
import { assertNotProductionData } from '@/lib/appEnv';

export async function middleware(request: NextRequest) {
  // The test site stops here if it was pointed at the production database.
  assertNotProductionData();
  // Tell the root layout which path this is (it cannot see the URL); always overwritten, so a client cannot set it.
  // Built per use, so refreshed session cookies set on `request` below are forwarded too.
  const forwarded = () => {
    const h = new Headers(request.headers);
    h.set('x-hgt-path', request.nextUrl.pathname);
    return { headers: h };
  };
  let response = NextResponse.next({ request: forwarded() });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request: forwarded() });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refreshes the session cookie; checks the sign-in's signature locally when it can, not a trip to the Auth server.
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const isPublic = isPublicPath(path);
  if (!data?.claims?.sub && !isPublic) {
    const redirect = NextResponse.redirect(new URL('/login', publicOrigin(request)));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}

export const config = {
  // Not for files: the service worker and pictures need no sign-in check.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sw.js|brand/|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|json)$).*)'],
};

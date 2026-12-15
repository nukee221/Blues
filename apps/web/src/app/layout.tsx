import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import { TabBar } from '@/components/TabBar';
import { getCurrentPlayer } from '@/lib/auth';
import { PageFrame } from '@/components/PageFrame';
import { STYLE_COOKIE, STYLE_INFO } from '@/lib/appStyle';
import { APP_NAME, splitGolf } from '@/lib/brand';
import { clubNameFor, tourName } from '@/lib/brandServer';
import { createAdminClient } from '@/lib/supabase/admin';
import { inAppPlatform, styleInUse } from '@/lib/inApp';
import { PushRegister } from '@/components/PushRegister';
import { NativeTabSync } from '@/components/NativeTabSync';
import { AppUpdateNotice } from '@/components/AppUpdateNotice';
import { RememberClub } from '@/components/RememberClub';
import { SideMenu } from '@/components/SideMenu';
import { BackButton } from '@/components/BackButton';
import NavProgress from '@/components/NavProgress';
import { Suspense } from 'react';
import { LangProvider } from '@/components/LangProvider';
import { getLang } from '@/lib/i18nServer';
import { isStaging } from '@/lib/appEnv';
import '@fontsource-variable/inter';
import '@fontsource/anton/400.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/oswald/700.css';

export const metadata: Metadata = {
  title: APP_NAME,
  icons: { icon: '/brand/flag-icon.png', apple: '/brand/apple-touch-icon.png' },
  // Added to the home screen it opens full screen like an app (iPhone reads these; the manifest covers Android).
  appleWebApp: { capable: true, title: 'Golf Format', statusBarStyle: 'default' },
};
/** The phone's top bar follows the app style (cookie; the signed-in choice is mirrored there when saved). */
export async function generateViewport(): Promise<Viewport> {
  const saved = (await cookies()).get(STYLE_COOKIE)?.value;
  const style = styleInUse({ platform: await inAppPlatform(), saved, chosen: saved !== undefined });
  return { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: STYLE_INFO[style].barDark
    ? [{ media: '(prefers-color-scheme: light)', color: STYLE_INFO[style].bar }, { media: '(prefers-color-scheme: dark)', color: STYLE_INFO[style].barDark }]
    : STYLE_INFO[style].bar };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The scorecard (/c/<code>) is cached offline by a service worker, so it must not carry the
  // signed-in tab bar (or anything else about the account). Middleware sets x-hgt-path on every request.
  const path = (await headers()).get('x-hgt-path') ?? '';
  const onScorecard = path.startsWith('/c/');
  const lang = await getLang();
  // The TV leaderboard draws the whole screen itself: no header, no tabs, no account.
  if (path.startsWith('/tv/')) {
    return (
      <html lang={lang}>
        <body className="bg-navy-950"><LangProvider lang={lang}>{children}</LangProvider></body>
      </html>
    );
  }
  const current = onScorecard ? null : await getCurrentPlayer();
  // In the store apps (store apps step 5) the native tab bar replaces ours, and the iPhone app starts in Apple style.
  const platform = await inAppPlatform();
  const cookieStyle = (await cookies()).get(STYLE_COOKIE)?.value;
  const style = current?.player
    ? styleInUse({ platform, saved: current.player.app_style, chosen: current.player.app_style_chosen !== false })
    : styleInUse({ platform, saved: cookieStyle, chosen: cookieStyle !== undefined });
  // The name at the top: the tour on its spectator and scorecard pages, the person's tour or club, else Golf Format Club.
  const admin = createAdminClient();
  const club = current?.player ? await clubNameFor(admin, current.player) : null;
  const tourPage = !current?.player && (onScorecard || path === '/c' || path.startsWith('/watch'));
  const topName = (current?.player ? club : tourPage ? await tourName(admin) : null) ?? APP_NAME;
  const [before, golf, after] = splitGolf(topName);
  return (
    <html lang={lang} data-theme={style} data-in-app={platform ?? undefined}>
      <body className="edge-slashes">
        <LangProvider lang={lang}>
        <Suspense fallback={null}><NavProgress /></Suspense>
        {isStaging() && (
          <div data-testid="test-site-banner" role="note" className="relative z-20 bg-yellow-300 px-4 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] text-center text-sm font-bold text-black">
            TEST SITE: made-up league. Nothing here is real.
          </div>
        )}
        <header className="app-header relative z-10 border-b-2 border-gold-400/70 bg-navy-950/90 backdrop-blur">
          <div className="mx-auto flex max-w-xl items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
            <div className="flex min-w-0 items-center gap-1">
              {current?.player && <BackButton onTour={current.player.on_tour !== false} />}
              {/* Signed out (login, scorecard): no background load of Home, which only redirects to login. */}
              <Link href={path.startsWith('/watch') && !current?.player ? '/watch' : '/'} prefetch={current?.player ? undefined : false} className="flex min-h-[52px] min-w-0 items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- small static mark, no optimizer needed */}
                <img src="/brand/flag-icon.webp" alt="" width={36} height={36} className="h-9 w-9 shrink-0" />
                <span className="display truncate pr-1 text-xl text-white" data-testid="top-name">
                  {before}{golf && <span className="text-gold-grad">{golf}</span>}{after}
                </span>
              </Link>
            </div>
            {current?.player && (
              <SideMenu me={{ id: current.player.id, name: current.player.name, photoVersion: current.player.photo_version ?? null, handicap: current.player.handicap_index == null ? null : Number(current.player.handicap_index), isCommissioner: current.player.is_commissioner, onTour: current.player.on_tour !== false }} />
            )}
          </div>
        </header>
        <main className="relative z-[1] mx-auto max-w-xl px-5 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-4">
          <PageFrame initialPath={path}>{children}</PageFrame>
          <p className="eyebrow mt-12 text-center text-[11px] text-silver-400" data-testid="app-name">{APP_NAME}</p>
        </main>
        {current?.player && <RememberClub name={club} />}
        {platform && <AppUpdateNotice platform={platform} />}
        {platform && <NativeTabSync signedIn={!!current?.player} onTour={current?.player?.on_tour !== false} />}
        {current?.player && platform && <PushRegister platform={platform} />}
        {current?.player && <TabBar onTour={current.player.on_tour !== false} inApp={!!platform} />}
        </LangProvider>
      </body>
    </html>
  );
}

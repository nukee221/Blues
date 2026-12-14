'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { tabsFor } from '@/lib/nav';
import { isNative, nativeTabBar } from '@/lib/native';
import { useT } from '@/components/LangProvider';

/**
 * In the store apps the phone draws the bottom tabs itself (store apps step 7). This keeps it in step with the page:
 * which tabs (tour or own; none when signed out), which one is current, and a tapped tab opens its page. The chat
 * badge is sent by TabBar, which already watches for new messages. Renders nothing.
 */
export function NativeTabSync({ signedIn, onTour }: { signedIn: boolean; onTour: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();

  useEffect(() => {
    if (!isNative()) return;
    if (!signedIn) return nativeTabBar.setTabs([], null);
    nativeTabBar.setTabs(tabsFor(onTour).map(({ href, label, icon }) => ({ href, label: t(label), icon })), '/rounds/new');
  }, [signedIn, onTour, t]);

  useEffect(() => {
    if (!isNative() || !signedIn) return;
    const tab = tabsFor(onTour).find((x) => pathname === x.href || pathname.startsWith(`${x.href}/`));
    nativeTabBar.setCurrent(tab?.href ?? null);
  }, [pathname, signedIn, onTour]);

  useEffect(() => (isNative() ? nativeTabBar.onTap((href) => router.push(href)) : undefined), [router]);
  return null;
}

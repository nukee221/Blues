'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from '@/components/Icons';
import { tabsFor } from '@/lib/nav';
import { RoundInPlayBar } from '@/components/RoundInPlayBar';
import { useT } from '@/components/LangProvider';
import { nativeTabBar, nativeTabsReady, onNativeTabsChange } from '@/lib/native';

/**
 * Bottom tabs: a floating rounded bar, the current tab in a soft bubble, and a round Play button beside it that starts
 * a round from any page. Clear of the phone's home bar. Admin is in the side menu.
 *
 * Each tab and Play load in the background (Stephen, Dec 2026), so a tap opens at once; a copy older than 30 seconds
 * (next.config staleTimes) is fetched fresh instead.
 */
export function TabBar({ onTour = true, inApp = false }: { onTour?: boolean; inApp?: boolean }) {
  const pathname = usePathname();
  const t = useT();
  const nativeShown = useSyncExternalStore(onNativeTabsChange, nativeTabsReady, () => false);
  // The chat dot: anything new from someone else since the player last opened the chat (checked every minute).
  const [chatNew, setChatNew] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => {
      if (!onTour || pathname === '/chat') return setChatNew(false);
      fetch('/api/chat/new', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((r: { new?: boolean } | null) => alive && r && setChatNew(!!r.new))
        .catch(() => {});
    };
    check();
    const t = setInterval(check, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pathname, onTour]);
  // In the store apps the same new-message check puts a badge on the native Chat tab.
  useEffect(() => {
    if (inApp && onTour) nativeTabBar.setBadge('/chat', chatNew ? 1 : 0);
  }, [inApp, onTour, chatNew]);
  // iPhone Safari can leave a bottom-pinned bar where the keyboard's top edge was (mid-screen) after typing. Hide it
  // while a text box has the keyboard open, and bring it back a moment after the keyboard closes: shown afresh, it lands
  // at the bottom again.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const isText = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(el.type));
    const on = (e: FocusEvent) => {
      if (!isText(e.target)) return;
      clearTimeout(t);
      setTyping(true);
    };
    const off = () => {
      clearTimeout(t);
      t = setTimeout(() => setTyping(isText(document.activeElement)), 350);
    };
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      clearTimeout(t);
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
    };
  }, []);
  const tabs = tabsFor(onTour);
  const playing = pathname === '/rounds/new';
  if (typing) return null;
  // In the store apps the phone's own tab bar replaces these tabs, but only once it has said it is showing; the
  // round-in-play bar stays.
  if (inApp && nativeShown) {
    return (
      <div className="app-dock pointer-events-none fixed inset-x-0 bottom-0 z-10 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-xl px-3"><RoundInPlayBar /></div>
      </div>
    );
  }
  return (
    <div className="app-dock pointer-events-none fixed inset-x-0 bottom-0 z-10 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-xl px-3"><RoundInPlayBar /></div>
      <div className="mx-auto flex max-w-xl items-center gap-2 px-3">
        <nav aria-label="Primary" className="app-tabbar pointer-events-auto flex-1 rounded-full border border-white/15 bg-navy-900/85 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md">
          <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
            {tabs.map((tab) => {
              const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
              return (
                <li key={tab.href}>
                  <Link
                    href={tab.href}
                    prefetch
                    aria-current={active ? 'page' : undefined}
                    className={`tab flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-full font-label text-[10px] font-semibold uppercase tracking-wide ${
                      active ? 'tab-on bg-gold-400/15 text-gold-400' : 'text-silver-300'
                    }`}
                  >
                    <span className="relative">
                      <Icon name={tab.icon} />
                      {tab.href === '/chat' && chatNew && <span data-testid="chat-dot" aria-label={t('New messages')} className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brandred-500 ring-2 ring-navy-900" />}
                    </span>
                    {t(tab.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <Link
          href="/rounds/new"
          prefetch
          aria-label={t('Play')}
          aria-current={playing ? 'page' : undefined}
          className="play-button pointer-events-auto flex h-[62px] w-[62px] shrink-0 flex-col items-center justify-center rounded-full border-2 border-white/25 bg-gold-400 font-label text-[11px] font-bold uppercase tracking-wide text-navy-950 shadow-[0_8px_24px_rgba(0,0,0,0.35)] ring-4 ring-navy-950/60"
        >
          <Icon name="play" className="h-6 w-6" />
          {t('Play')}
        </Link>
      </div>
    </div>
  );
}

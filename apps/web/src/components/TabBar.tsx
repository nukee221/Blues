'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { chatHasNew } from '@/actions/chat';
import { Icon, type IconName } from '@/components/Icons';

const BASE_TABS: { href: string; label: string; icon: IconName }[] = [
  { href: '/events', label: 'Events', icon: 'events' },
  { href: '/standings', label: 'Standings', icon: 'standings' },
  { href: '/c', label: 'Code', icon: 'code' },
  { href: '/chat', label: 'Chat', icon: 'chat' },
  { href: '/me', label: 'Me', icon: 'me' },
];

/** Someone not on the tour roster (signed up on their own): their rounds, stats and profile. */
const OWN_TABS: { href: string; label: string; icon: IconName }[] = [
  { href: '/feed', label: 'Feed', icon: 'home' },
  { href: '/rounds', label: 'Rounds', icon: 'events' },
  { href: '/stats', label: 'Stats', icon: 'standings' },
  { href: '/clubs', label: 'Clubs', icon: 'clubs' },
  { href: '/me', label: 'Me', icon: 'me' },
];

/** Bottom tabs: an icon with a short label under it, equal widths, clear of the phone's home bar. */
export function TabBar({ isCommissioner, onTour = true }: { isCommissioner: boolean; onTour?: boolean }) {
  const pathname = usePathname();
  // The chat dot: anything new from someone else since the player last opened the chat (checked every minute).
  const [chatNew, setChatNew] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => {
      if (!onTour || pathname === '/chat') return setChatNew(false);
      chatHasNew().then((r) => alive && r.ok && setChatNew(r.data)).catch(() => {});
    };
    check();
    const t = setInterval(check, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pathname, onTour]);
  const tabs = !onTour ? OWN_TABS : isCommissioner ? [...BASE_TABS, { href: '/admin', label: 'Admin', icon: 'admin' as IconName }] : BASE_TABS;
  return (
    <nav
      aria-label="Primary"
      className="app-tabbar fixed inset-x-0 bottom-0 z-10 border-t-2 border-gold-400/70 bg-navy-950/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-xl" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((t) => {
          const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className={`tab flex min-h-[56px] flex-col items-center justify-center gap-0.5 border-t-2 font-label text-[11px] font-semibold uppercase tracking-widest ${
                  active ? '-mt-0.5 border-gold-400 text-gold-400' : 'border-transparent text-silver-300'
                }`}
              >
                <span className="relative">
                  <Icon name={t.icon} />
                  {t.href === '/chat' && chatNew && <span data-testid="chat-dot" aria-label="New messages" className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brandred-500 ring-2 ring-navy-950" />}
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

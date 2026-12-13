'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@/components/Avatar';
import { Icon, type IconName } from '@/components/Icons';
import { useT } from '@/components/LangProvider';

type Me = { id: string; name: string; photoVersion: number | null; handicap: number | null; isCommissioner: boolean; onTour: boolean };

/** The side menu (top right): your profile, then your stats and trophies, clubs and friends, and Admin for commissioners. */
export function SideMenu({ me }: { me: Me }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const pathname = usePathname();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  const groups: { href: string; label: string; icon: IconName }[][] = [
    [
      { href: '/', label: 'Home', icon: 'home' },
      { href: '/stats', label: 'My stats', icon: 'stats' },
      { href: '/goals', label: 'Goals', icon: 'goal' },
      { href: '/trophies', label: 'Trophy room', icon: 'standings' },
      { href: '/rounds', label: 'My rounds', icon: 'rounds' },
    ],
    [
      { href: '/clubs', label: 'Clubs', icon: 'clubs' },
      { href: `/players/${me.id}/follows?tab=following`, label: 'Friends', icon: 'friends' },
      ...(me.onTour ? [{ href: '/chat', label: 'Chat', icon: 'chat' as IconName }] : []),
    ],
    ...(me.isCommissioner ? [[{ href: '/admin', label: 'Admin', icon: 'admin' as IconName }]] : []),
  ];

  return (
    <>
      <button type="button" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-full text-silver-300 hover:text-gold-400">
        <Icon name="menu" className="h-7 w-7" />
      </button>
      {/* On the page itself, not in the top bar: the bar's blur would hold it inside the bar. Clipped, so the closed panel doesn't widen the page. */}
      {mounted && createPortal(
      <div aria-hidden={!open} className={`fixed inset-0 z-30 overflow-hidden transition-[visibility] duration-200 ${open ? '' : 'pointer-events-none invisible'}`}>
        <div onClick={() => setOpen(false)} className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`} />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          inert={!open}
          className={`side-menu absolute inset-y-0 right-0 flex w-[82%] max-w-xs flex-col overflow-y-auto bg-navy-900 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl transition-transform duration-200 ${open ? 'translate-x-0' : 'translate-x-full'}`}
        >
          <div className="flex items-start justify-between gap-2 border-b border-white/10 bg-navy-800 px-4 py-4">
            <Link href="/me" className="flex min-w-0 items-center gap-3">
              <Avatar playerId={me.id} name={me.name} photoVersion={me.photoVersion} size={56} />
              <span className="min-w-0">
                <span className="block truncate text-xl font-bold text-white">{me.name}</span>
                <span className="block text-sm text-gold-400">{t('My profile')}{me.handicap != null ? ` · ${me.handicap.toFixed(1)}` : ''}</span>
              </span>
            </Link>
            <button ref={closeRef} type="button" aria-label={t('Close menu')} onClick={() => setOpen(false)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-silver-300 hover:text-white">
              <Icon name="close" />
            </button>
          </div>
          <nav aria-label="Menu links" className="flex-1 px-2 py-2">
            {groups.map((g, i) => (
              <ul key={i} className={i ? 'mt-2 border-t border-white/10 pt-2' : ''}>
                {g.map((l) => {
                  const here = pathname === l.href.split('?')[0];
                  return (
                    <li key={l.href}>
                      <Link href={l.href} aria-current={here ? 'page' : undefined} className={`flex min-h-[48px] items-center gap-4 rounded-xl px-3 text-[17px] ${here ? 'bg-gold-400/15 text-gold-400' : 'text-white hover:bg-white/5'}`}>
                        <Icon name={l.icon} className="h-6 w-6 text-silver-300" />
                        {t(l.label)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ))}
          </nav>
        </aside>
      </div>,
      document.body)}
    </>
  );
}

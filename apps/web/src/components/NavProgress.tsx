'use client';
import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * A bar across the top the moment a link or tab is tapped, until the next page is on screen (Stephen, Dec 2026: taps
 * felt like they lagged, because nothing changed until the whole page was ready). Only for links to another page of
 * the app; a new tab, a download or a link to another site is left alone.
 */
export default function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [on, setOn] = useState(false);
  useEffect(() => setOn(false), [pathname, search]);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setOn(false), 15000); // never stuck if a page never comes
    return () => window.clearTimeout(t);
  }, [on]);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
      setOn(true);
    };
    // Capture: Next's links cancel the browser's own click before it would reach here.
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, []);
  if (!on) return null;
  return (
    <div role="status" aria-label="Loading" data-testid="nav-progress" className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[100] h-2 overflow-hidden bg-white/15">
      <div className="nav-progress h-full w-1/3 bg-gold-400" />
    </div>
  );
}

'use client';
import { useT } from '@/components/LangProvider';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import RegisterServiceWorker from '@/app/c/RegisterServiceWorker';

/** Next's own copy of the page older than this is fetched fresh too (the phone's saved copy always is). */
const STALE_MS = 30_000;
/** One refresh each time the app opens: a phone whose clock runs fast would otherwise find every copy old. */
let refreshed = false;

/**
 * The home screen opens at once from the phone's saved copy (sw.js, Stephen Dec 2026), then refreshes itself:
 * "Updating…" until the fresh copy is in, or "No signal" if there's none. `renderedAt` is when the server made the page.
 */
export default function SavedScreen({ renderedAt }: { renderedAt: number }) {
  const t = useT();
  const router = useRouter();
  const [, start] = useTransition();
  const [note, setNote] = useState<'updating' | 'offline' | null>(null);
  useEffect(() => {
    // A saved copy (sw.js tags it), or Next's own copy over 30 s old.
    const saved = !!document.querySelector('meta[name="hgt-saved"]');
    if ((!saved && Date.now() - renderedAt < STALE_MS) || refreshed) return setNote(null);
    if (!navigator.onLine) return setNote('offline');
    // An untagged old copy: once only, in case the refresh fell back to a full load that brought the same copy (a
    // tagged one can't: sw.js goes to the network when asked again straight away).
    const key = `hgt-refreshed-${renderedAt}`;
    try {
      if (!saved && sessionStorage.getItem(key)) return setNote(null);
      sessionStorage.setItem(key, '1');
    } catch {
      // private mode: refresh anyway
    }
    refreshed = true;
    setNote('updating');
    start(() => router.refresh());
  }, [renderedAt, router]);
  useEffect(() => {
    // Signal back while showing the saved copy: fetch the fresh one now.
    const on = () => {
      if (refreshed) return setNote(null);
      refreshed = true;
      setNote('updating');
      start(() => router.refresh());
    };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [renderedAt, router]);
  return (
    <>
      <RegisterServiceWorker scope="/" />
      {note && (
        <p role="status" data-testid="saved-screen" className="mx-auto w-fit rounded-full border border-white/20 bg-navy-900/80 px-3 py-1 text-center text-xs font-semibold text-silver-300">
          {note === 'updating' ? t("Updating…") : t("No signal · showing your last saved screen")}
        </p>
      )}
    </>
  );
}

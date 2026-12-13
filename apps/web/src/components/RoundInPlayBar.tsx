'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { rememberedHole } from '@/lib/roundHole';
import { useT } from '@/components/LangProvider';

type Round = { href: string; course: string } | null;
/** One look-up shared across page changes; asked again after 30 seconds, or straight away after leaving a round. */
let cache: { at: number; p: Promise<Round> } | null = null;
function load(fresh: boolean): Promise<Round> {
  if (!fresh && cache && Date.now() - cache.at < 30_000) return cache.p;
  const p = fetch('/api/me/in-play', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<Round>;
  cache = { at: Date.now(), p };
  return p;
}
const isRoundPage = (path: string) => /^\/rounds\/[0-9a-f-]{36}(\/|$)/i.test(path) || /^\/c\/[^/]+/.test(path);
/** Home, Feed and My rounds already show the "Round in play" card. */
const HAS_CARD = ['/', '/feed', '/rounds'];
const hidden = (path: string) => isRoundPage(path) || HAS_CARD.includes(path);

/**
 * "⛳ Round in play · Hole 7 · Back to it" just above the bottom tabs on every page while I'm in a round (Stephen,
 * Dec 2026), like Home's card; not on the round's own pages. Opens on the hole this phone was last on.
 */
export function RoundInPlayBar() {
  const t = useT();
  const pathname = usePathname();
  const [round, setRound] = useState<Round>(null);
  const [hole, setHole] = useState<number | null>(null);
  const [prev, setPrev] = useState(pathname);
  useEffect(() => {
    let live = true;
    const leftRound = isRoundPage(prev) && !isRoundPage(pathname);
    setPrev(pathname);
    if (hidden(pathname)) return;
    void load(leftRound).then((r) => {
      if (!live) return;
      setRound(r);
      setHole(r ? rememberedHole(r.href) : null);
    });
    return () => { live = false; };
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = !!round && !hidden(pathname);
  // Room under the page for the bar, so it never covers the last thing on it (globals.css).
  useEffect(() => {
    document.body.toggleAttribute('data-in-play', show);
    return () => document.body.removeAttribute('data-in-play');
  }, [show]);
  if (!show) return null;
  return (
    <Link href={round!.href} prefetch className="pointer-events-auto mb-2 flex min-h-[48px] items-center gap-3 rounded-2xl border-2 border-gold-400 bg-navy-900/95 px-4 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md" data-testid="round-in-play-bar">
      <span aria-hidden="true">⛳</span>
      <span className="min-w-0 flex-1">
        <span className="block font-label text-xs font-semibold uppercase tracking-wider text-gold-400">{t('Round in play')}{hole ? ` · ${t('Hole {n}', { n: hole })}` : ''}</span>
        <span className="block truncate text-sm text-white">{round!.course}</span>
      </span>
      <span className="shrink-0 font-label text-sm font-bold uppercase tracking-wide text-gold-400">{t("Back to it →")}</span>
    </Link>
  );
}

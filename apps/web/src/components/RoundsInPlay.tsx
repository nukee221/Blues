import Link from 'next/link';
import type { InPlay } from '@/lib/inPlayServer';
import { getT } from '@/lib/i18nServer';

/** "Back to your round" (or "Terry added you to a round · Join" when someone else started it): shown at the top of Home, My rounds and the Feed while a round is going. */
export async function RoundsInPlay({ rounds }: { rounds: InPlay[] }) {
  const t = await getT();
  if (!rounds.length) return null;
  return (
    <section aria-label={t("Round in play")} className="space-y-2">
      {rounds.map((r) => (
        <Link key={r.href} href={r.href} className="flex min-h-[64px] items-center gap-3 rounded-2xl border-2 border-gold-400 bg-gold-400/10 p-3">
          <span className="relative flex h-3 w-3 shrink-0" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-400 opacity-60" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-gold-400" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="eyebrow block text-gold-400">{r.addedBy ? t('{name} added you to a round', { name: r.addedBy }) : t("Round in play")}</span>
            <span className="block truncate font-semibold text-white">{r.course}</span>
            <span className="block truncate text-sm text-silver-300">{r.detail}</span>
          </span>
          <span className="btn-gold shrink-0 px-4">{r.addedBy ? 'Join' : t("Back to it")}</span>
        </Link>
      ))}
    </section>
  );
}

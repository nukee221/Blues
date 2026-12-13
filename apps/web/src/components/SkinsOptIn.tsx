'use client';
import { useT } from '@/components/LangProvider';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setOwnSkins } from '@/actions/skins';
import { setOwnNassau } from '@/actions/nassau';

/** Event page, for a signed-up player while sign-up is open: in or out of the skins (or the Nassau). */
export default function SkinsOptIn({ eventId, inSkins: fromPage, label, game = 'skins' }: { eventId: string; inSkins: boolean; label: string; game?: 'skins' | 'nassau' }) {
  const t = useT();
  // In or out at once (Stephen, Dec 2026); back if it couldn't be saved.
  const [inSkins, setIn] = useState(fromPage);
  useEffect(() => setIn(fromPage), [fromPage]);
  const name = game === 'nassau' ? 'Nassau' : 'skins';
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = () => {
    setError(null);
    const was = inSkins;
    setIn(!was);
    start(async () => {
      try {
        const r = game === 'nassau' ? await setOwnNassau(eventId, !was) : await setOwnSkins(eventId, !was);
        if (!r.ok) { setIn(was); return setError(r.error); }
        router.refresh();
      } catch {
        setIn(was);
        setError(t("Not saved: check your connection and try again"));
      }
    });
  };
  return (
    <div className="space-y-1 rounded-xl border-2 border-gold-400/70 bg-navy-800 p-3">
      <p className="text-base"><span className="font-semibold text-gold-400">{game === 'nassau' ? t("🤝 Nassau") : t("💰 Skins")}</span> <span className="text-silver-300">· {label}</span></p>
      <button type="button" disabled={pending} onClick={go} aria-pressed={inSkins}
        className={`w-full ${inSkins ? 'inline-flex min-h-[48px] items-center justify-center rounded-lg border-2 border-white/25 px-5 font-label text-lg font-semibold uppercase tracking-wider text-silver-300' : 'btn-gold'}`}>
        {inSkins ? t('You’re in · Leave the {name}', { name: t(name) }) : t('Join the {name}', { name: t(name) })}
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-red-300">{error}</p>}
    </div>
  );
}

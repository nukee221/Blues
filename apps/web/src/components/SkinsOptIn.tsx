'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setOwnSkins } from '@/actions/skins';
import { setOwnNassau } from '@/actions/nassau';

/** Event page, for a signed-up player while sign-up is open: in or out of the skins (or the Nassau). */
export default function SkinsOptIn({ eventId, inSkins, label, game = 'skins' }: { eventId: string; inSkins: boolean; label: string; game?: 'skins' | 'nassau' }) {
  const name = game === 'nassau' ? 'Nassau' : 'skins';
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = () => {
    setError(null);
    start(async () => {
      try {
        const r = game === 'nassau' ? await setOwnNassau(eventId, !inSkins) : await setOwnSkins(eventId, !inSkins);
        if (!r.ok) return setError(r.error);
        router.refresh();
      } catch {
        setError('Not saved: check your connection and try again');
      }
    });
  };
  return (
    <div className="space-y-1 rounded-xl border-2 border-gold-400/70 bg-navy-800 p-3">
      <p className="text-base"><span className="font-semibold text-gold-400">{game === 'nassau' ? '🤝 Nassau' : '💰 Skins'}</span> <span className="text-silver-300">· {label}</span></p>
      <button type="button" disabled={pending} onClick={go} aria-pressed={inSkins}
        className={`w-full disabled:opacity-50 ${inSkins ? 'inline-flex min-h-[48px] items-center justify-center rounded-lg border-2 border-white/25 px-5 font-label text-lg font-semibold uppercase tracking-wider text-silver-300' : 'btn-gold'}`}>
        {inSkins ? `You’re in · Leave the ${name}` : `Join the ${name}`}
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-red-300">{error}</p>}
    </div>
  );
}

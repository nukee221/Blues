'use client';
import { useState, useTransition } from 'react';
import { setRoundLink } from '@/actions/roundLink';
import { useT } from '@/components/LangProvider';
import type { RoundLinkView } from '@/lib/roundLinkServer';

/** Round menu: let others follow this round by link. The player who started it turns it on; anyone in it can stop it. */
export default function RoundLink({ roundId, link, onChange }: { roundId: string; link: RoundLinkView; onChange: (token: string | null) => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const btn = 'flex min-h-[44px] items-center rounded-lg border-2 border-white/30 px-3 text-sm font-semibold disabled:opacity-50';
  const run = (on: boolean) => start(async () => {
    setMsg(null);
    const r = await setRoundLink(roundId, on).catch(() => null);
    if (r?.ok) onChange(r.data.token);
    else setMsg(t(r ? r.error : 'That didn’t go through. Check your signal and try again.'));
  });
  const share = async () => {
    const url = `${window.location.origin}/follow/${link.token}`;
    if (typeof navigator.share === 'function') return void navigator.share({ title: t('Follow our round'), url }).catch(() => {});
    await (navigator.clipboard?.writeText(url) ?? Promise.reject()).then(() => setMsg(t('Link copied')), () => setMsg(url));
  };
  if (!link.token && !link.canTurnOn) return null;
  return (
    <div className="space-y-2 border-t border-white/15 pt-2" data-testid="round-link">
      <p className="text-sm text-silver-300">
        {link.token
          ? t('Anyone with the link can see the course, the hole you’re on, and everyone’s names and scores, so they can tell where you are. Bets and stats are not shown. It stops at midnight, or when anyone in the group stops it.')
          : t('Send family or friends a link to watch this round. Anyone with the link can see the course, the hole you’re on, and everyone’s names and scores, so they can tell where you are. Bets and stats are not shown.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {link.token ? (
          <>
            <button type="button" onClick={() => void share()} className="min-h-[44px] rounded-lg bg-gold-400 px-3 text-sm font-semibold text-navy-950">{t('Send the link')}</button>
            <a href={`/follow/${link.token}`} target="_blank" rel="noopener noreferrer" className={btn}>{t('See what they see')}</a>
            <button type="button" disabled={pending} onClick={() => run(false)} className={btn}>{t('Stop the link')}</button>
          </>
        ) : <button type="button" disabled={pending} onClick={() => run(true)} className={btn}>{t('Let others follow this round')}</button>}
      </div>
      <p role="status" className="break-all text-sm font-semibold text-white">{msg}</p>
    </div>
  );
}

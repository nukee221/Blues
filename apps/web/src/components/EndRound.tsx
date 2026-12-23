'use client';
import { useT } from '@/components/LangProvider';

/** Everyone left early (HQ #34): Finish becomes this separate choice. The scores stay; no alerts, no results. */
export default function EndRound({ disabled, onEnd }: { disabled: boolean; onEnd: () => void }) {
  const t = useT();
  return (
    <section aria-label={t('End the round')} className="space-y-2 rounded-xl border-2 border-gold-400/60 p-3">
      <p className="font-semibold">{t('Nobody is still playing.')}</p>
      <p className="text-sm text-silver-300">{t('Ending it here keeps every score. Nobody is alerted, and it won’t count as a full round for anyone.')}</p>
      <button type="button" disabled={disabled} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => {
        if (window.confirm(t('Nobody is still playing. End the round here?'))) onEnd();
      }}>{t('End the round here')}</button>
    </section>
  );
}

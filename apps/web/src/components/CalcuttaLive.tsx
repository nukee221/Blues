'use client';
import { useState, useTransition } from 'react';
import { placeBid } from '@/actions/calcutta';
import { dollars } from '@/lib/money';
import { useAuction } from '@/lib/useAuction';
import { useT } from '@/components/LangProvider';

/** Event page during live bidding in the app: the player up now, the high bid, and Bid buttons; then what has sold. */
export default function CalcuttaLive({ eventId }: { eventId: string }) {
  const t = useT();
  const { state, error, refresh } = useAuction(eventId);
  const [custom, setCustom] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const up = state?.up ?? null;
  const bid = (cents: number) => {
    if (!up) return;
    setMsg(null);
    start(async () => {
      try {
        const r = await placeBid(eventId, up.playerId, cents);
        setMsg(r.ok ? t("Bid in") : r.error);
        if (r.ok) setCustom('');
        await refresh();
      } catch {
        setMsg(t("Not sent: check your connection and try again"));
      }
    });
  };
  return (
    <section aria-labelledby="calcutta-live">
      <h2 id="calcutta-live" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>🔴 Calcutta auction · live</span>
        <span className="text-xs">pot {dollars(state?.potCents ?? 0)}</span>
      </h2>
      {!state ? (
        <p className="mt-3 text-silver-300">{error ?? t("Loading…")}</p>
      ) : up ? (
        <div className="mt-3 space-y-3 rounded-xl border-2 border-gold-400/70 bg-navy-800 p-4" aria-live="polite">
          <p className="eyebrow text-xs text-gold-400">{t("Up now")}</p>
          <p className="display text-3xl">{up.name}</p>
          <p className="text-lg">
            {up.highCents === null ? <span className="text-silver-300">{t("No bids yet")}</span> : (
              <><span className="text-gold-grad display text-2xl tracking-normal">{dollars(up.highCents)}</span> <span className={up.mine ? 'font-semibold text-gold-400' : 'text-silver-300'}>· {up.mine ? 'you’re high' : up.highBidder}</span></>
            )}
          </p>
          <button type="button" disabled={pending || up.mine} onClick={() => bid(up.nextCents)} className="btn-gold w-full disabled:opacity-50">
            {up.mine ? t("You’re high") : `Bid ${dollars(up.nextCents)}`}
          </button>
          <div className="flex items-center gap-2">
            <span className="font-semibold">$</span>
            <input inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t("More")} aria-label={`Your own bid on ${up.name}`}
              className="h-12 min-w-0 flex-1 rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg font-semibold text-white" />
            <button type="button" disabled={pending || !custom.trim()} onClick={() => bid(Math.round(Number(custom) * 100))}
              className="inline-flex min-h-[48px] items-center rounded-lg border-2 border-white/25 px-4 font-label font-semibold uppercase tracking-wider disabled:opacity-50">{t("Bid")}</button>
          </div>
          {msg && !(msg === 'Bid in' && !up.mine) && <p role="status" className={`text-sm font-semibold ${msg === 'Bid in' ? 'text-gold-400' : 'text-red-300'}`}>{msg}</p>}
        </div>
      ) : (
        <p className="mt-3 text-silver-300">{state.left.length ? t("Waiting for the commissioner to put up the next player…") : t("The auction is over.")}</p>
      )}
      {state && state.sold.length > 0 && (
        <ul className="mt-3 divide-y divide-white/10">
          {state.sold.map((s) => (
            <li key={s.playerId} className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-sm">
              <span className="min-w-0"><span className="font-semibold">{s.name}</span> <span className="text-silver-300">· {s.buyer}</span></span>
              <span className="shrink-0 font-semibold">{dollars(s.priceCents)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

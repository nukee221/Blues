'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { placeBid } from '@/actions/calcutta';
import { dollars } from '@/lib/money';
import { useT } from '@/components/LangProvider';

export type BidRow = { playerId: string; name: string; highCents: number | null; mine: boolean; bids: number };

/** Event page while silent bidding is open: the high bid on each player (not who), and a bid box per player. */
export default function CalcuttaBids({ eventId, rows, minBidCents, raiseCents, closes }: { eventId: string; rows: BidRow[]; minBidCents: number; raiseCents: number; closes: string }) {
  const t = useT();
  const total = rows.reduce((sum, r) => sum + (r.highCents ?? 0), 0);
  return (
    <section aria-labelledby="calcutta-bids">
      <h2 id="calcutta-bids" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>🏆 Calcutta bids</span>
        <span className="text-xs">pot so far {dollars(total)}</span>
      </h2>
      <p className="mt-2 text-sm text-silver-300">Silent bidding until {closes}. The high bid on each player buys them. Each bid must beat the last by {dollars(raiseCents)}.</p>
      <ul className="mt-2 divide-y divide-white/10">
        {rows.map((r) => <Row key={r.playerId} eventId={eventId} row={r} next={r.highCents === null ? Math.max(100, minBidCents) : r.highCents + raiseCents} />)}
      </ul>
    </section>
  );
}

function Row({ eventId, row, next }: { eventId: string; row: BidRow; next: number }) {
  const t = useT();
  const router = useRouter();
  const [amount, setAmount] = useState(String(next / 100));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bid = () => {
    setMsg(null);
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents < next) return setMsg(`Bid at least ${dollars(next)}`);
    start(async () => {
      try {
        const r = await placeBid(eventId, row.playerId, cents);
        if (!r.ok) return setMsg(r.error);
        setMsg(t("Bid in"));
        router.refresh();
      } catch {
        setMsg(t("Not sent: check your connection and try again"));
      }
    });
  };
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{row.name}</span>
        <span className="text-right text-sm">
          {row.highCents === null ? <span className="text-silver-400">{t("No bids yet")}</span> : (
            <>
              <span className="text-gold-grad display text-lg tracking-normal">{dollars(row.highCents)}</span>
              <span className={row.mine ? ' font-semibold text-gold-400' : ' text-silver-300'}>{row.mine ? ' · you’re high' : ` · ${row.bids} bid${row.bids === 1 ? '' : 's'}`}</span>
            </>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="font-semibold">$</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`Your bid on ${row.name}`}
          className="h-12 w-28 rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg font-semibold text-white" />
        <button type="button" disabled={pending || row.mine} onClick={bid} className="btn-gold flex-1 disabled:opacity-50">{row.mine ? t("You’re high") : 'Bid'}</button>
      </div>
      {msg && <p role="status" className={`text-sm font-semibold ${msg === 'Bid in' ? 'text-gold-400' : 'text-red-300'}`}>{msg}</p>}
    </li>
  );
}

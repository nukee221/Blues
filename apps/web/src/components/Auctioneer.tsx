'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { endUp, putUp } from '@/actions/calcutta';
import { dollars } from '@/lib/money';
import { useAuction } from '@/lib/useAuction';

/** Admin event page during live bidding in the app: put players up one at a time, then Sold or Pass. */
export default function Auctioneer({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { state, error, refresh } = useAuction(eventId);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ ok: boolean; error?: string }>) => {
    setMsg(null);
    start(async () => {
      const r = await f();
      if (!r.ok) setMsg(r.error ?? 'Not saved');
      await refresh();
      router.refresh();
    });
  };
  if (!state) return <p className="text-sm text-gray-700">{error ?? 'Loading the auction…'}</p>;
  const up = state.up;
  return (
    <div className="space-y-3 border-t pt-3" aria-label="Auctioneer">
      <p className="font-semibold">Auctioneer · pot {dollars(state.potCents)} · {state.sold.length} sold, {state.left.length + (up ? 1 : 0)} to go</p>
      {up ? (
        <div className="space-y-2 rounded border-2 border-green-700 p-3" aria-live="polite">
          <p className="text-sm font-semibold text-gray-600">Up now</p>
          <p className="text-xl font-bold">{up.name}</p>
          <p className="text-lg">{up.highCents === null ? 'No bids yet' : `${dollars(up.highCents)} · ${up.highBidder} · ${up.bids} bid${up.bids === 1 ? '' : 's'}`}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending || up.highCents === null} onClick={() => run(() => endUp(eventId, true))} className="h-12 rounded bg-green-700 font-bold text-white disabled:opacity-50">Sold</button>
            <button type="button" disabled={pending} onClick={() => run(() => endUp(eventId, false))} className="h-12 rounded border border-gray-400 font-bold text-gray-800 disabled:opacity-50">Pass</button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-gray-700">{state.left.length ? 'Put up the next player:' : 'Everyone is sold. Fix sales or half buy-backs below.'}</p>
      )}
      {msg && <p role="alert" className="text-sm font-semibold text-red-700">{msg}</p>}
      {!up && state.left.length > 0 && (
        <ul className="divide-y">
          {state.left.map((p) => (
            <li key={p.playerId} className="flex min-h-[48px] items-center justify-between gap-2">
              <span className="font-semibold">{p.name}</span>
              <button type="button" disabled={pending} onClick={() => run(() => putUp(eventId, p.playerId))} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Put up</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

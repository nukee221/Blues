'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { closeBidding, saveLot, setCalcutta } from '@/actions/calcutta';
import { formatCentral, isoToCentralInput } from '@/lib/time';
import Auctioneer from '@/components/Auctioneer';
import { dollars } from '@/lib/money';
import type { CalcuttaSettings, LotRow } from '@/lib/calcutta';

type P = { id: string; name: string };
type High = { playerId: string; bidderName: string; amountCents: number; bids: number };
type Props = { eventId: string; settings: CalcuttaSettings; lots: LotRow[]; field: P[]; buyers: P[]; open: boolean; highs: High[] };

const OTHER = 'other';
const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const toCents = (s: string) => (s.trim() === '' ? 0 : Math.round(Number(s) * 100));

/** Admin event page: the Calcutta — settings (places, cuts) and the auction results typed in player by player. */
export default function CalcuttaAdmin({ eventId, settings, lots, field, buyers, open, highs }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<'off' | 'live' | 'silent' | 'auction'>(settings.mode);
  const [deadline, setDeadline] = useState(settings.deadline ? isoToCentralInput(settings.deadline) : '');
  const [minBid, setMinBid] = useState(settings.minBidCents ? String(settings.minBidCents / 100) : '');
  const [raise, setRaise] = useState(String(settings.raiseCents / 100));
  const [places, setPlaces] = useState(settings.places.map(String));
  const [cuts, setCuts] = useState(settings.cuts.map((c) => ({ name: c.name, pct: String(c.pct) })));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const lotOf = new Map(lots.map((l) => [l.playerId, l]));
  const nameOf = new Map(buyers.map((b) => [b.id, b.name]));
  const pot = lots.reduce((s, l) => s + l.priceCents, 0);
  const total = places.reduce((s, p) => s + (Number(p) || 0), 0);
  const btn = (on: boolean) => `h-11 rounded border font-bold ${on ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`;
  const input = 'h-11 rounded border border-gray-300 px-2 text-lg';

  const save = () => {
    setMsg(null);
    start(async () => {
      const r = await setCalcutta(eventId, { mode, deadline, minBidCents: toCents(minBid), raiseCents: Math.max(100, toCents(raise) || 100), places: places.map((p) => Number(p) || 0), cuts: cuts.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), pct: Number(c.pct) || 0 })) });
      setMsg(r.ok ? 'Saved' : r.error);
      if (r.ok) router.refresh();
    });
  };

  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="calcutta-h">
      <h2 id="calcutta-h" className="text-lg font-bold">Calcutta</h2>
      <p className="text-sm text-gray-600">Players are auctioned; the pot is every winning bid added up. Cuts come off the top, then the places are paid. Money is paid outside the app.</p>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Calcutta">
        <button type="button" aria-pressed={mode === 'off'} onClick={() => setMode('off')} className={btn(mode === 'off')}>Off</button>
        <button type="button" aria-pressed={mode === 'live'} onClick={() => setMode('live')} className={btn(mode === 'live')}>In person</button>
        <button type="button" aria-pressed={mode === 'silent'} onClick={() => setMode('silent')} className={btn(mode === 'silent')}>Silent bids</button>
        <button type="button" aria-pressed={mode === 'auction'} onClick={() => setMode('auction')} className={btn(mode === 'auction')}>Live in the app</button>
      </div>
      {mode !== 'off' && (
        <>
          {mode === 'live' && <p className="text-sm text-gray-600">Run the auction in person, then type each winning bid below.</p>}
          {mode === 'auction' && <p className="text-sm text-gray-600">You put players up one at a time from this page; everyone bids on their phone from the event page and sees the high bid live. Tap Sold or Pass, then the next player.</p>}
          {mode === 'silent' && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">Players bid on their phones from the event page until the deadline. The high bid on each player becomes the sale; you can still fix sales and half buy-backs after.</p>
              <label className="block">
                <span className="font-semibold">Bidding closes (Central time)</span>
                <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="Bidding closes" className={`${input} w-full`} />
              </label>
            </div>
          )}
          {(mode === 'silent' || mode === 'auction') && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-sm font-semibold">Minimum bid $</span>
                  <input inputMode="decimal" value={minBid} onChange={(e) => setMinBid(e.target.value)} placeholder="0" aria-label="Minimum bid in dollars" className={`${input} w-full`} />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold">Each bid beats by $</span>
                  <input inputMode="decimal" value={raise} onChange={(e) => setRaise(e.target.value)} aria-label="Raise in dollars" className={`${input} w-full`} />
                </label>
              </div>
            </div>
          )}
          <fieldset className="space-y-2">
            <legend className="font-semibold">Payouts (% of the pot after cuts)</legend>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {places.map((p, i) => (
                <label key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-1">
                  <span className="w-9 text-sm font-semibold">{ord(i + 1)}</span>
                  <input inputMode="decimal" value={p} aria-label={`${ord(i + 1)} place %`} onChange={(e) => setPlaces(places.map((x, j) => (j === i ? e.target.value : x)))} className={`${input} w-full min-w-0`} />
                  <span>%</span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setPlaces([...places, '0'])} className="min-h-[44px] font-semibold text-green-800 underline">Add a place</button>
              {places.length > 1 && <button type="button" onClick={() => setPlaces(places.slice(0, -1))} className="min-h-[44px] font-semibold text-gray-700 underline">Remove last</button>}
              <span className={`ml-auto text-sm font-semibold ${Math.abs(total - 100) < 0.001 ? 'text-green-800' : 'text-red-700'}`}>Total {Math.round(total * 100) / 100}%</span>
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-semibold">Cuts off the top</legend>
            {cuts.length === 0 && <p className="text-sm text-gray-600">None. Add one for the club or a person.</p>}
            {cuts.map((c, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_4rem_auto_auto] items-center gap-2">
                <input value={c.name} placeholder="Club" aria-label={`Cut ${i + 1} name`} onChange={(e) => setCuts(cuts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={`${input} w-full min-w-0`} />
                <input inputMode="decimal" value={c.pct} aria-label={`Cut ${i + 1} %`} onChange={(e) => setCuts(cuts.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} className={`${input} w-full`} />
                <span>%</span>
                <button type="button" onClick={() => setCuts(cuts.filter((_, j) => j !== i))} className="min-h-[44px] px-1 font-semibold text-gray-700 underline">Remove</button>
              </div>
            ))}
            {cuts.length < 5 && <button type="button" onClick={() => setCuts([...cuts, { name: '', pct: '10' }])} className="min-h-[44px] font-semibold text-green-800 underline">Add a cut</button>}
          </fieldset>
        </>
      )}
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save Calcutta</button>
        {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
      </div>
      {settings.mode === 'silent' && open && (
        <div className="space-y-2 border-t pt-3">
          <p className="font-semibold">Bidding open until {settings.deadline ? formatCentral(settings.deadline) : '—'}</p>
          <p className="text-sm text-gray-700">High bids · total {dollars(highs.reduce((t, h) => t + h.amountCents, 0))} · {highs.length} of {field.length} players bid on</p>
          <ul className="divide-y">
            {[...field].sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
              const h = highs.find((x) => x.playerId === p.id);
              return (
                <li key={p.id} className="flex min-h-[44px] items-center justify-between gap-2 py-1">
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-right text-sm text-gray-700">{h ? `${h.bidderName} · ${dollars(h.amountCents)} · ${h.bids} bid${h.bids === 1 ? '' : 's'}` : 'No bids'}</span>
                </li>
              );
            })}
          </ul>
          <CloseNow eventId={eventId} />
        </div>
      )}
      {settings.mode === 'auction' && <Auctioneer eventId={eventId} />}
      {(settings.mode === 'live' || settings.mode === 'auction' || (settings.mode === 'silent' && !open && settings.closedAt)) && (
        <div className="space-y-2 border-t pt-3">
          <p className="font-semibold">Auction results · pot {dollars(pot)} · {lots.length} of {field.length} sold</p>
          {field.length === 0 && <p className="text-sm text-gray-600">Nobody is registered yet.</p>}
          <ul className="divide-y">
            {[...field].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
              <LotEditor key={p.id} eventId={eventId} player={p} lot={lotOf.get(p.id) ?? null} buyers={buyers} buyerName={(l) => (l.buyerPlayerId ? nameOf.get(l.buyerPlayerId) ?? 'Player' : l.buyerName ?? '')} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function LotEditor({ eventId, player, lot, buyers, buyerName }: { eventId: string; player: P; lot: LotRow | null; buyers: P[]; buyerName: (l: LotRow) => string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [buyer, setBuyer] = useState(lot ? lot.buyerPlayerId ?? OTHER : '');
  const [other, setOther] = useState(lot?.buyerName ?? '');
  const [price, setPrice] = useState(lot ? String(lot.priceCents / 100) : '');
  const [half, setHalf] = useState(lot?.halfBack ?? false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (clear: boolean) => {
    setMsg(null);
    const cents = toCents(price);
    if (!clear && (!Number.isFinite(cents) || cents < 0)) return setMsg('Type the price in dollars');
    if (!clear && !buyer) return setMsg('Pick the buyer');
    start(async () => {
      const r = await saveLot(eventId, player.id, clear ? null : { buyerPlayerId: buyer === OTHER ? null : buyer, buyerName: buyer === OTHER ? other : null, priceCents: cents, halfBack: half });
      if (!r.ok) return setMsg(r.error);
      setOpen(false);
      router.refresh();
    });
  };
  const input = 'h-11 rounded border border-gray-300 px-2 text-lg';
  return (
    <li className="py-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left">
        <span className="font-semibold">{player.name}</span>
        <span className="text-sm text-gray-700">{lot ? `${buyerName(lot)} · ${dollars(lot.priceCents)}${lot.halfBack ? ' · ½ back' : ''}` : 'Not sold'}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded bg-gray-50 p-2">
          <label className="block">
            <span className="text-sm font-semibold">Bought by</span>
            <select value={buyer} onChange={(e) => setBuyer(e.target.value)} aria-label={`Buyer of ${player.name}`} className={`${input} w-full bg-white`}>
              <option value="">Pick…</option>
              {buyers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              <option value={OTHER}>Someone not on the tour…</option>
            </select>
          </label>
          {buyer === OTHER && <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Their name" aria-label={`Buyer name for ${player.name}`} className={`${input} w-full`} />}
          <label className="flex items-center gap-2">
            <span className="font-semibold">Price $</span>
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} aria-label={`Price for ${player.name}`} className={`${input} w-28`} />
          </label>
          <label className="flex min-h-[44px] items-center gap-3">
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} className="h-5 w-5" />
            <span>{player.name} bought back half{toCents(price) > 0 ? ` (pays ${dollars(Math.ceil(toCents(price) / 2))})` : ''}</span>
          </label>
          <div className="flex items-center gap-3">
            <button type="button" disabled={pending} onClick={() => run(false)} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save sale</button>
            {lot && <button type="button" disabled={pending} onClick={() => run(true)} className="min-h-[44px] font-semibold text-gray-700 underline">Clear</button>}
            {msg && <p role="alert" className="text-sm font-semibold text-red-700">{msg}</p>}
          </div>
        </div>
      )}
    </li>
  );
}

function CloseNow({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      const r = await closeBidding(eventId);
      if (!r.ok) return setMsg(r.error);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!sure ? (
        <button type="button" onClick={() => setSure(true)} className="min-h-[44px] rounded border border-red-700 px-4 font-semibold text-red-700">Close bidding now</button>
      ) : (
        <>
          <span className="text-sm font-semibold">Close now? The high bids become the sales.</span>
          <button type="button" disabled={pending} onClick={go} className="min-h-[44px] rounded bg-red-700 px-4 font-semibold text-white disabled:opacity-50">Yes, close</button>
          <button type="button" onClick={() => setSure(false)} className="min-h-[44px] font-semibold text-gray-700 underline">Cancel</button>
        </>
      )}
      {msg && <p role="alert" className="text-sm font-semibold text-red-700">{msg}</p>}
    </div>
  );
}

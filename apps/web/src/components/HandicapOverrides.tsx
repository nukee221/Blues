'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setHandicapOverride } from '@/actions/handicapOverrides';
import { formatHandicap } from '@/lib/handicapFormat';

export type OverrideRow = { playerId: string; name: string; index: number; reason: string };
export type OverridePlayer = { id: string; name: string; index: number | null };

/** Commissioner: set a player's handicap index for this event only (logged), or clear it. */
export default function HandicapOverrides({ eventId, players, overrides }: { eventId: string; players: OverridePlayer[]; overrides: OverrideRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pick, setPick] = useState('');
  const [index, setIndex] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const own = players.find((p) => p.id === pick)?.index ?? null;

  function save(playerId: string, value: number | null, why: string) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await setHandicapOverride(eventId, playerId, value, why);
        if (!r.ok) return setError(r.error);
        setNotice(r.data.cards ? `Saved · ${r.data.cards} unsigned card${r.data.cards === 1 ? '' : 's'} updated` : 'Saved');
        setPick('');
        setIndex('');
        setReason('');
        router.refresh();
      } catch {
        setError('Could not reach the server. Try again.');
      }
    });
  }
  // "+2.1" is a plus handicap (stored as -2.1), as on the roster.
  const parsed = index.trim() === '' ? NaN : index.trim().startsWith('+') ? -Number(index.trim().slice(1)) : Number(index.trim());

  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="handicap-overrides">
      <h2 id="handicap-overrides" className="text-lg font-semibold">Handicap overrides</h2>
      <p className="text-sm text-gray-600">A player’s handicap index for this event only. Tee sheets and match cards use it; unsigned cards already out are updated. Every change is logged.</p>
      {overrides.length > 0 && (
        <ul className="space-y-1">
          {overrides.map((o) => (
            <li key={o.playerId} className="flex min-h-[44px] items-center justify-between gap-2 rounded border px-3">
              <span className="min-w-0">
                <span className="font-semibold">{o.name}</span> plays off <strong>{formatHandicap(o.index)}</strong>
                <span className="block truncate text-sm text-gray-600">{o.reason}</span>
              </span>
              <button type="button" disabled={pending} className="min-h-[44px] px-3 text-red-700 disabled:opacity-50" onClick={() => save(o.playerId, null, 'Override cleared')}>
                Clear
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2">
        <select aria-label="Player" className="min-h-[44px] rounded border px-3 text-base" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose a player…</option>
          {players.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({formatHandicap(p.index)})</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            Index for this event
            <input className="block min-h-[44px] w-full rounded border px-2 text-base" inputMode="decimal" placeholder={own != null ? formatHandicap(own) : 'e.g. 12.4'} value={index} onChange={(e) => setIndex(e.target.value)} />
          </label>
          <label className="text-sm">
            Reason
            <input className="block min-h-[44px] w-full rounded border px-2 text-base" placeholder="e.g. new GHIN not posted" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
        <button type="button" disabled={pending || !pick || Number.isNaN(parsed) || !reason.trim()} onClick={() => save(pick, parsed, reason)} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">
          Save override
        </button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {notice && <p role="status" className="text-green-800">{notice}</p>}
    </section>
  );
}

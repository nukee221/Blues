'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { adminSetRegistration } from '@/actions/registration';

export type RosterPlayer = { id: string; name: string };

export default function AdminRegistrations({
  eventId,
  registered,
  roster,
  waitlist = [],
  limit = null,
}: {
  eventId: string;
  registered: RosterPlayer[];
  roster: RosterPlayer[];
  /** In waitlist order. */
  waitlist?: RosterPlayer[];
  limit?: number | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const inField = new Set([...registered, ...waitlist].map((p) => p.id));
  const available = roster.filter((p) => !inField.has(p.id));

  function set(playerId: string, status: 'registered' | 'withdrawn') {
    setError(null);
    start(async () => {
      try {
        const result = await adminSetRegistration(eventId, playerId, status);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setPick('');
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Update failed');
      }
    });
  }

  return (
    <section id="registrations" className="scroll-mt-20 space-y-3">
      <h2 className="text-lg font-semibold">Registered ({registered.length}{limit !== null ? ` of ${limit}` : ''})</h2>
      {limit !== null && registered.length > limit && <p className="text-sm text-amber-800">Over the field limit (added by a commissioner).</p>}
      <ul className="space-y-1">
        {registered.map((p) => (
          <li key={p.id} className="flex min-h-[44px] items-center justify-between rounded border px-3">
            <span>{p.name}</span>
            <button
              type="button"
              disabled={pending}
              onClick={() => set(p.id, 'withdrawn')}
              className="min-h-[44px] px-3 text-red-700 disabled:opacity-50"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {waitlist.length > 0 && (
        <div className="space-y-1">
          <h3 className="font-semibold">Waitlist ({waitlist.length})</h3>
          <ol className="space-y-1">
            {waitlist.map((p, i) => (
              <li key={p.id} className="flex min-h-[44px] items-center justify-between gap-2 rounded border px-3">
                <span>{i + 1}. {p.name}</span>
                <span className="flex">
                  <button type="button" disabled={pending} onClick={() => set(p.id, 'registered')} className="min-h-[44px] px-3 font-semibold text-green-800 disabled:opacity-50">
                    Move up
                  </button>
                  <button type="button" disabled={pending} onClick={() => set(p.id, 'withdrawn')} className="min-h-[44px] px-3 text-red-700 disabled:opacity-50">
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="flex gap-2">
        <select
          aria-label="Player to add"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          className="min-h-[44px] flex-1 rounded border px-3 text-base"
        >
          <option value="">Add a player…</option>
          {available.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button
          type="button"
          disabled={pending || !pick}
          onClick={() => set(pick, 'registered')}
          className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50"
        >
          Add
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}

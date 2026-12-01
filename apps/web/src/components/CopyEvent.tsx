'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { copyEvent } from '@/actions/events';

/** Copy this event into a new draft (settings and courses; no dates, players or results). */
export default function CopyEvent({ eventId, seasons, current }: { eventId: string; seasons: { id: string; year: number }[]; current: string }) {
  const router = useRouter();
  const [season, setSeason] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="space-y-2 rounded border p-3" aria-labelledby="copy-event">
      <h2 id="copy-event" className="text-lg font-semibold">Copy event</h2>
      <p className="text-sm text-gray-600">
        Makes a new draft with the same settings and courses. Dates, the registration deadline, players, groups, teams, pods and results are not copied.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          Season
          <select className="block min-h-[44px] rounded border px-2 text-base" value={season} onChange={(e) => setSeason(e.target.value)}>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>{s.year}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={pending || !season}
          className="min-h-[44px] rounded border-2 border-green-800 px-4 font-semibold text-green-800 disabled:opacity-50"
          onClick={() => {
            setError(null);
            start(async () => {
              try {
                const r = await copyEvent(eventId, season);
                if (r.ok) router.push(`/admin/events/${r.data.id}`);
                else setError(r.error);
              } catch {
                setError('Could not reach the server. Try again.');
              }
            });
          }}
        >
          {pending ? 'Copying…' : 'Copy event'}
        </button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}

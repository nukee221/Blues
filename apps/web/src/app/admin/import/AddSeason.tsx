'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addSeason } from '@/actions/importSquabbit';

/** Add a season by year (past seasons need to exist before their events are imported). */
export default function AddSeason({ years }: { years: number[] }) {
  const router = useRouter();
  const [year, setYear] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="season-h" className="space-y-2 rounded border p-3">
      <h2 id="season-h" className="font-bold">Seasons</h2>
      <p className="text-sm text-gray-700">In the app: {years.length ? years.join(', ') : 'none'}. Add a past season before importing its events.</p>
      <div className="flex gap-2">
        <input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="e.g. 2024" aria-label="Season year" className="min-h-[44px] w-32 rounded border px-3" />
        <button type="button" disabled={pending || year.length !== 4} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50"
          onClick={() => start(async () => { const r = await addSeason(Number(year)); setMsg(r.ok ? `Added ${year}` : r.error); if (r.ok) { setYear(''); router.refresh(); } })}>
          Add season
        </button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </section>
  );
}

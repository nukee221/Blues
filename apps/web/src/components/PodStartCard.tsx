'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createPodMatchCard } from '@/actions/bracket';

/** A pod match's player starts the match card (the event's course; date optional); both get the code by email. */
export default function PodStartCard({ eventId, matchId }: { eventId: string; matchId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-red w-full">
        Start match card
      </button>
    );
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await createPodMatchCard(eventId, matchId, null, date || null);
      if (r.ok) router.refresh();
      else setError(r.error);
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="eyebrow block text-silver-300">
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border-2 border-white/20 bg-navy-900 px-2 text-base text-white focus:border-gold-400 focus:outline-none" />
      </label>
      <button type="submit" disabled={busy} className="btn-red w-full disabled:opacity-50">
        {busy ? 'Creating…' : 'Create card and email both players'}
      </button>
      {error && <p role="alert" className="text-brandred-500">{error}</p>}
    </form>
  );
}

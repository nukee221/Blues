'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setChampionshipPlayoff } from '@/actions/championship';

/** Admin event page: the players tied for 1st after 54 holes, and who won the playoff. */
export default function ChampionshipPlayoff({ eventId, tied, winnerId }: { eventId: string; tied: { id: string; name: string }[]; winnerId: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (id: string | null) => {
    setError(null);
    start(async () => {
      const r = await setChampionshipPlayoff(eventId, id);
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  };
  return (
    <section className="space-y-2 rounded border p-3" aria-labelledby="playoff-h">
      <h2 id="playoff-h" className="text-lg font-bold">Playoff for 1st</h2>
      {tied.length === 0 ? (
        <p className="text-sm text-gray-600">No tie for 1st to settle. Once every card is signed, any players tied for 1st show here and you record who won the playoff.</p>
      ) : (
        <>
          <p className="text-sm text-gray-600">Tied for 1st: tap the playoff winner. The others share 2nd. The event can be finalized once a winner is recorded.</p>
          <div className="flex flex-wrap gap-2">
            {tied.map((p) => (
              <button key={p.id} type="button" disabled={pending} onClick={() => save(p.id)}
                className={`min-h-[44px] rounded-lg px-4 font-semibold ${winnerId === p.id ? 'bg-green-700 text-white' : 'border border-gray-300 text-gray-900'}`}
                aria-pressed={winnerId === p.id}>
                {winnerId === p.id ? `🏆 ${p.name}` : p.name}
              </button>
            ))}
          </div>
          {winnerId && <button type="button" disabled={pending} onClick={() => save(null)} className="text-sm font-semibold text-red-700">Clear the winner</button>}
        </>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </section>
  );
}

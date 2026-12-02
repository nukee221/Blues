'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setFlights } from '@/actions/flights';
import { FLIGHTS } from '@/lib/flights';

type Row = { id: string; name: string; index: number | null; flight: string | null };

/** Admin event page: put each registered player in a flight (lowest handicap first, to make it quick). */
export default function FlightsAdmin({ eventId, players }: { eventId: string; players: Row[] }) {
  const router = useRouter();
  const [picks, setPicks] = useState<Record<string, string | null>>(() => Object.fromEntries(players.map((p) => [p.id, p.flight])));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sorted = [...players].sort((a, b) => (a.index ?? 99) - (b.index ?? 99) || a.name.localeCompare(b.name));
  const count = (f: string) => Object.values(picks).filter((x) => x === f).length;
  const save = () => {
    setMsg(null);
    start(async () => {
      const r = await setFlights(eventId, picks);
      setMsg(r.ok ? 'Saved' : r.error);
      if (r.ok) router.refresh();
    });
  };
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="flights-h">
      <h2 id="flights-h" className="text-lg font-bold">Flights</h2>
      <p className="text-sm text-gray-600">Tap a letter for each player (lowest handicap first). Each flight gets its own leaderboard; season points still come from the overall finish. Leave everyone on – for no flights.</p>
      {players.length === 0 ? (
        <p className="text-sm text-gray-600">Nobody is registered yet.</p>
      ) : (
        <>
          <p className="text-sm font-semibold text-gray-800">{FLIGHTS.map((f) => `${f}: ${count(f)}`).join(' · ')}</p>
          <ul className="divide-y">
            {sorted.map((p) => (
              <li key={p.id} className="space-y-1 py-2">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{p.name}</span>
                  <span className="shrink-0 text-xs text-gray-600">Index {p.index ?? '–'}</span>
                </p>
                <span className="grid grid-cols-5 gap-1" role="group" aria-label={`${p.name} flight`}>
                  {[...FLIGHTS, null].map((f) => {
                    const on = (picks[p.id] ?? null) === f;
                    return (
                      <button key={f ?? 'none'} type="button" aria-pressed={on} aria-label={f ? `Flight ${f}` : 'No flight'}
                        onClick={() => setPicks((x) => ({ ...x, [p.id]: f }))}
                        className={`h-11 rounded border font-bold ${on ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`}>
                        {f ?? '–'}
                      </button>
                    );
                  })}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <button type="button" disabled={pending} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save flights</button>
            {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
          </div>
        </>
      )}
    </section>
  );
}

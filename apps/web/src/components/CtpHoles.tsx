'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setCtpHoles } from '@/actions/closestPin';
import { formatDistance } from '@/lib/closestPin';

type Props = {
  roundId: string;
  holes: { number: number; par: number }[];
  chosen: number[];
  results: { hole: number; leader: { name: string; inches: number } | null }[];
};

/** Admin round page: tick the closest-to-the-pin holes; the winners so far for paying out. */
export default function CtpHoles({ roundId, holes, chosen, results }: Props) {
  const router = useRouter();
  const [picked, setPicked] = useState<number[]>(chosen);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (n: number) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n].sort((a, b) => a - b)));
  const par3s = holes.filter((h) => h.par === 3).map((h) => h.number);
  const save = () => {
    setMsg(null);
    start(async () => {
      const r = await setCtpHoles(roundId, picked);
      setMsg(r.ok ? 'Saved' : r.error);
      if (r.ok) router.refresh();
    });
  };
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="ctp-h">
      <h2 id="ctp-h" className="text-lg font-bold">Closest to the pin</h2>
      <p className="text-sm text-gray-600">Tick the holes. On those holes the scorer enters whoever in the group is closest on the green, with the distance.</p>
      <div className="grid grid-cols-6 gap-2">
        {holes.map((h) => {
          const on = picked.includes(h.number);
          return (
            <button key={h.number} type="button" onClick={() => toggle(h.number)} aria-pressed={on} aria-label={`Hole ${h.number}, par ${h.par}`}
              className={`flex min-h-[48px] flex-col items-center justify-center rounded border text-sm ${on ? 'border-green-800 bg-green-700 text-white' : h.par === 3 ? 'border-green-800 text-green-900' : 'border-gray-300 text-gray-700'}`}>
              <span className="font-bold">{h.number}</span>
              <span className="text-xs">par {h.par}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {par3s.length > 0 && <button type="button" onClick={() => setPicked(par3s)} className="min-h-[44px] rounded border border-green-800 px-3 font-semibold text-green-800">All par 3s</button>}
        <button type="button" onClick={() => setPicked([])} className="min-h-[44px] rounded border px-3 font-semibold text-gray-800">None</button>
        <button type="button" disabled={pending} onClick={save} className="ml-auto min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save holes</button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
      {results.length > 0 && (
        <div>
          <h3 className="font-semibold">Winners so far</h3>
          <ul className="divide-y">
            {results.map((r) => (
              <li key={r.hole} className="flex justify-between gap-2 py-2">
                <span>Hole {r.hole}</span>
                <span className="text-right">{r.leader ? <><span className="font-semibold">{r.leader.name}</span> · {formatDistance(r.leader.inches)}</> : <span className="text-gray-600">Nobody on the green yet</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

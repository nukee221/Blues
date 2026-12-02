'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setPointsOptions } from '@/actions/pointsOptions';

/** Admin event page: double points, LIV-style individual points on team events, or no season points. */
export default function PointsOptions({ eventId, team, multiplier, individual, noPoints, final }: { eventId: string; team: boolean; multiplier: number; individual: number[] | null; noPoints: boolean; final: boolean }) {
  const router = useRouter();
  const [double, setDouble] = useState(multiplier === 2);
  const [both, setBoth] = useState(!!individual?.length);
  const [list, setList] = useState(individual?.join(', ') ?? '');
  const [none, setNone] = useState(noPoints);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await setPointsOptions(eventId, { multiplier: double ? 2 : 1, individual: team && both ? list : '', noPoints: none });
    setMsg(r.ok ? 'Points options saved' : r.error);
    if (r.ok) router.refresh();
  });
  const row = 'flex min-h-[44px] items-center gap-2 text-sm';
  return (
    <section aria-labelledby="pts-h" className="space-y-2 rounded border p-3">
      <h2 id="pts-h" className="text-lg font-bold">Points options</h2>
      {final && <p className="text-sm text-gray-600">The event is final: reopen it to change these.</p>}
      <label className={row}><input type="checkbox" checked={double} disabled={final || none} onChange={(e) => setDouble(e.target.checked)} className="h-5 w-5" /> Double points (e.g. the last event of the year)</label>
      {team && (
        <>
          <label className={row}><input type="checkbox" checked={both} disabled={final || none} onChange={(e) => setBoth(e.target.checked)} className="h-5 w-5" /> Individual points too, for each player&rsquo;s own score (LIV style)</label>
          {both && (
            <label className="block text-sm">Individual points by place (1st, 2nd, …; ties share)
              <input value={list} disabled={final} onChange={(e) => setList(e.target.value)} placeholder="e.g. 330, 110, 90, 70, 57" className="min-h-[44px] w-full rounded border px-3" aria-label="Individual points by place" />
            </label>
          )}
        </>
      )}
      <label className={row}><input type="checkbox" checked={none} disabled={final} onChange={(e) => setNone(e.target.checked)} className="h-5 w-5" /> No season points for this event</label>
      <button type="button" disabled={pending || final} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save points options</button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </section>
  );
}

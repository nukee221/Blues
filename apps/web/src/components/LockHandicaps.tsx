'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { lockRoundHandicaps } from '@/actions/signing';

/** Admin round page: some players' handicaps are not locked in yet (the tee sheet was not sent), so net = gross. */
export default function LockHandicaps({ roundId, missing }: { roundId: string; missing: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () => start(async () => {
    const r = await lockRoundHandicaps(roundId);
    if (!r.ok) return setMsg(r.error);
    setMsg(`Handicaps locked in for ${r.data.locked} player${r.data.locked === 1 ? '' : 's'}${r.data.noIndex.length ? `. No index yet: ${r.data.noIndex.join(', ')} (add it on Admin > Players, then tap again)` : ''}`);
    router.refresh();
  });
  return (
    <section aria-label="Handicaps" className="space-y-2 rounded border-2 border-amber-500 bg-amber-50 p-3">
      <p className="text-sm text-amber-900">
        <span className="font-semibold">{missing} player{missing === 1 ? '' : 's'} without a handicap for this round.</span> Handicaps are locked in when the
        tee sheet is sent; until then net scores show as gross. Lock them in now (each player&rsquo;s current index, this course and the event&rsquo;s allowance).
      </p>
      <button type="button" disabled={pending} onClick={go} className="min-h-[44px] rounded bg-amber-600 px-4 font-semibold text-white disabled:opacity-50">Lock in handicaps</button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </section>
  );
}

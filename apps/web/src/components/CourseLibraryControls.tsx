'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { runLibraryNow, setCourseClosed } from '@/actions/courseLibrary';

/** Admin › Course library: run it now instead of waiting for the scheduler. */
export function RunLibraryButton() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} className="min-h-[44px] w-full rounded bg-green-700 px-3 font-semibold text-white disabled:opacity-50" onClick={() => start(async () => {
        const r = await runLibraryNow();
        if (!r.ok) return setMsg(r.error);
        const parts = [r.data.seeded ? `${r.data.seeded} new names in the queue` : null, `checked ${r.data.checked}, added ${r.data.added}`, r.data.stopped].filter(Boolean);
        setMsg(parts.join(' · '));
        router.refresh();
      })}>{pending ? 'Looking up…' : 'Run now'}</button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

/** Mark a course closed (hidden from Start a round; past rounds kept), or open it again. */
export function CloseCourseButton({ id, name, closed }: { id: string; name: string; closed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={`${closed ? 'Reopen' : 'Mark closed'}: ${name}`} className="min-h-[44px] shrink-0 rounded border px-3 text-sm font-semibold disabled:opacity-50"
      onClick={() => start(async () => { const r = await setCourseClosed(id, !closed); if (r.ok) router.refresh(); })}>
      {closed ? 'Reopen' : 'Mark closed'}
    </button>
  );
}

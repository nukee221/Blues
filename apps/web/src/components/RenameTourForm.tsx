'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { renameTour } from '@/actions/clubs';

/** Admin: the tour's name, shown at the top for tour members (everyone else sees Golf Format Club). */
export function RenameTourForm({ name }: { name: string }) {
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2 rounded border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await renameTour(value);
          setMsg(r.ok ? 'Saved.' : r.error);
          router.refresh();
        });
      }}
    >
      <label htmlFor="tour-name" className="block font-semibold">Tour name</label>
      <p className="text-sm text-slate-600">Shown at the top of the app for tour members. Everyone else sees Golf Format Club.</p>
      <div className="flex gap-2">
        <input id="tour-name" value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} required className="min-h-[44px] min-w-0 flex-1 rounded border px-3" />
        <button type="submit" disabled={pending || value.trim().length < 2 || value.trim() === name} className="min-h-[44px] rounded bg-slate-900 px-4 font-semibold text-white disabled:opacity-50">Save</button>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </form>
  );
}

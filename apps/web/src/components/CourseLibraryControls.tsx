'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { keepCourseOpen, renameLibraryRow, runLibraryNow, sameAsLibraryCourse, setCourseClosed, setLibraryRowRemoved, startLibraryPart } from '@/actions/courseLibrary';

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
        const parts = [r.data.seeded ? `${r.data.seeded} new names` : null, `checked ${r.data.checked}, added ${r.data.added}`, r.data.stopped].filter(Boolean);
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

/** A part's list is filled and waiting: start its lookups. */
export function StartPartButton({ state, part, label }: { state: string; part: number; label: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} className="min-h-[44px] w-full rounded bg-green-700 px-3 font-semibold text-white disabled:opacity-50"
        onClick={() => start(async () => { const r = await startLibraryPart(state, part); if (!r.ok) return setMsg(r.error); router.refresh(); })}>
        {pending ? 'Starting…' : `List looks right: start ${label}`}
      </button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

/** Take any course off a part's list (one in the app is hidden from Start a round, rounds kept), or put it back. */
export function RemoveRowButton({ id, name, removed }: { id: string; name: string; removed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={`${removed ? 'Put back' : 'Remove'}: ${name}`} className="min-h-[44px] shrink-0 rounded border px-3 text-sm font-semibold disabled:opacity-50"
      onClick={() => start(async () => { const r = await setLibraryRowRemoved(id, !removed); if (r.ok) router.refresh(); })}>
      {removed ? 'Put back' : 'Remove'}
    </button>
  );
}

/** Still open? This course is one of the part's library names: make them one. Only a close name match is picked for you. */
export function SameCourseControl({ id, name, options }: { id: string; name: string; options: { id: string; name: string; likely: boolean }[] }) {
  const router = useRouter();
  const [pick, setPick] = useState(options[0]?.likely ? options[0].id : '');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!options.length) return null;
  return (
    <div className="space-y-1">
      <label className="block text-sm">Same course as
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded border px-2" aria-label={`Same course as (for ${name})`}>
          <option value="">Choose (only if it is the same course)</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={pending || !pick} aria-label={`Merge: ${name}`} className="min-h-[44px] w-full rounded border px-3 text-sm font-semibold disabled:opacity-50"
        onClick={() => start(async () => { const r = await sameAsLibraryCourse(id, pick); if (!r.ok) return setMsg(r.error); router.refresh(); })}>
        {pending ? 'Merging…' : `Merge (keeps the name ${name})`}
      </button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

/** Still open? It's its own course and still open: take it off the list. */
export function KeepOpenButton({ id, name, state, part }: { id: string; name: string; state: string; part: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} aria-label={`Keep, it's open: ${name}`} className="min-h-[44px] w-full rounded border px-3 text-sm font-semibold disabled:opacity-50"
        onClick={() => start(async () => { const r = await keepCourseOpen(id, state, part); if (!r.ok) return setMsg(r.error); router.refresh(); })}>
        {pending ? 'Saving…' : 'Keep, it’s open (its own course)'}
      </button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

/** A waiting course has a new name, or is really several courses: one name per line. */
export function RenameRowButton({ id, name, found = false }: { id: string; name: string; found?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return (
    <button type="button" aria-label={`New name: ${name}`} className="min-h-[44px] shrink-0 rounded border px-3 text-sm font-semibold" onClick={() => setOpen(true)}>New name</button>
  );
  return (
    <div className="mt-2 w-full space-y-1">
      <label className="block text-sm">{found ? `New name for ${name}. It changes in the app too.` : `New name for ${name}. Several courses at one club? One per line.`}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={found ? 1 : 3} maxLength={700} className="mt-1 block w-full rounded border px-2 py-1"
          placeholder={found ? '' : 'The Shoals – Fighting Joe\nThe Shoals – Schoolmaster'} aria-label={`New name for ${name}`} />
      </label>
      <div className="flex gap-2">
        <button type="button" disabled={pending || !text.trim()} className="min-h-[44px] flex-1 rounded border px-3 text-sm font-semibold disabled:opacity-50"
          onClick={() => start(async () => { const r = await renameLibraryRow(id, text); if (!r.ok) return setMsg(r.error); setOpen(false); setText(''); router.refresh(); })}>
          {pending ? 'Saving…' : 'Save new name'}
        </button>
        <button type="button" className="min-h-[44px] rounded border px-3 text-sm" onClick={() => { setOpen(false); setMsg(null); }}>Cancel</button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

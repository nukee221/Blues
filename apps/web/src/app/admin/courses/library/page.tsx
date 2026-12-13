import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { libraryOverview } from '@/lib/courseLibraryServer';
import { LIBRARY_CALLS_A_DAY, REVIEW_DAYS_AHEAD, STATUS_TEXT, type LibraryStatus } from '@/lib/courseLibrary';
import { formatShortDate } from '@/lib/time';
import { CloseCourseButton, KeepOpenButton, RemoveRowButton, RenameRowButton, SameCourseControl, RunLibraryButton, StartPartButton } from '@/components/CourseLibraryControls';

export const dynamic = 'force-dynamic';

const ORDER: LibraryStatus[] = ['held', 'added', 'linked', 'queued', 'no_match', 'incomplete', 'closed', 'error', 'removed'];
const SOURCE: Record<string, string> = { both: 'Both lists', osm: 'Map only', list: 'Our list only' };

/** Admin › Courses › Course library: every course, state by state, one part a week (Stephen, 2026-12-07). */
export default async function CourseLibraryPage({ searchParams }: { searchParams: Promise<{ part?: string }> }) {
  await requireCommissioner();
  const sp = await searchParams;
  const lib = await libraryOverview(createAdminClient());
  const busy = lib.parts.find((p) => p.counts.held) ?? lib.parts.find((p) => p.counts.queued) ?? [...lib.parts].reverse().find((p) => p.started);
  const open = sp.part ?? (busy ? `${busy.state}:${busy.part}` : null);
  return (
    <div className="space-y-4">
      <Link href="/admin/courses" className="inline-flex min-h-[44px] items-center">← Courses</Link>
      <h1 className="text-2xl font-bold">Course library</h1>
      <p className="text-sm text-gray-600">
        One part of a state each week. {REVIEW_DAYS_AHEAD} days before a part starts, its list fills in and waits for your OK: remove
        closed courses, driving ranges and duplicates, then tap Start. Each course name comes from OpenStreetMap and our own list, checked against each other, then
        is looked up in the course database and added straight into the app with its tees. Up to {LIBRARY_CALLS_A_DAY} lookups a
        day (2 a course, so about {Math.floor(LIBRARY_CALLS_A_DAY / 2)} courses a day; kept modest under the course database’s terms), run by the scheduler every 15 minutes.
      </p>
      {!lib.ready ? <p className="rounded bg-yellow-100 p-3">Waiting for migration 0081.</p> : <RunLibraryButton />}
      <ul className="space-y-2" aria-label="Parts">
        {lib.parts.map((p) => {
          const key = `${p.state}:${p.part}`;
          const held = p.counts.held ?? 0;
          const total = p.total - (p.counts.removed ?? 0);
          const done = total - (p.counts.queued ?? 0) - held;
          const label = `${p.stateName} ${p.part}`;
          return (
            <li key={key} className="rounded border p-3" data-testid="library-part">
              <Link href={`?part=${key}`} className="block min-h-[44px]">
                <div className="flex justify-between gap-2 font-semibold"><span>{p.stateName} {p.part}: {p.name}</span><span className="text-sm">{held ? `${total} courses: waiting for your OK` : p.started ? `${done} of ${total} checked` : `starts ${formatShortDate(p.startsOn)}`}</span></div>
                {p.started && <div className="text-sm text-gray-600">{ORDER.filter((s) => p.counts[s]).map((s) => `${STATUS_TEXT[s]} ${p.counts[s]}`).join(' · ')}</div>}
              </Link>
              {key === open && held > 0 && (
                <div className="mt-2 space-y-1">
                  <p className="text-sm">Check this list before any lookups. Remove anything closed, a driving range or a duplicate. Lookups start when you tap Start (even before {formatShortDate(p.startsOn)}).</p>
                  <StartPartButton state={p.state} part={p.part} label={label} />
                </div>
              )}
              {key === open && p.started && (
                <ul className="mt-2 divide-y border-t text-sm" aria-label={`${p.stateName} ${p.part} courses`}>
                  {lib.rows.filter((r) => r.state === p.state && r.part === p.part).map((r) => (
                    <li key={r.id} className="py-2" data-testid="library-row">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap gap-x-2"><span className={r.status === 'removed' ? 'font-semibold line-through' : 'font-semibold'}>{r.name}</span><span>{STATUS_TEXT[r.status as LibraryStatus]}</span></div>
                          <div className="text-gray-600">{[r.city, SOURCE[r.source], r.access !== 'unknown' ? r.access : null, r.note].filter(Boolean).join(' · ')}</div>
                        </div>
                        {(r.status === 'held' || r.status === 'queued' || r.status === 'removed') && <RemoveRowButton id={r.id} name={r.name} removed={r.status === 'removed'} />}
                      </div>
                      {(['held', 'queued', 'no_match'].includes(r.status) || (['linked', 'added', 'incomplete'].includes(r.status) && r.course_id)) && <div className="mt-1 flex justify-end"><RenameRowButton id={r.id} name={r.name} found={r.status !== 'held' && r.status !== 'queued' && r.status !== 'no_match'} /></div>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {lib.unconfirmed.length > 0 && (
        <section aria-label="Still open?" className="space-y-2">
          <h2 className="text-lg font-bold">Still open?</h2>
          <p className="text-sm text-gray-600">In the app, but neither list found them. If it is its own course and still open, keep it; if it is a library course under another spelling, merge them; if it has closed, mark it closed (hidden from Start a round; past rounds are kept).</p>
          {lib.unconfirmed.map((c) => (
            <div key={c.id} className="space-y-2 rounded border p-3" data-testid="still-open">
              <div className="flex items-center justify-between gap-2"><span>{c.name}{c.city ? ` · ${c.city}` : ''}</span><CloseCourseButton id={c.id} name={c.name} closed={false} /></div>
              <KeepOpenButton id={c.id} name={c.name} state={c.state} part={c.part} />
              <SameCourseControl id={c.id} name={c.name} options={c.options} />
            </div>
          ))}
        </section>
      )}
      {lib.closed.length > 0 && (
        <section aria-label="Closed courses" className="space-y-2">
          <h2 className="text-lg font-bold">Closed</h2>
          {lib.closed.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2 rounded border p-3"><span>{c.name}</span><CloseCourseButton id={c.id} name={c.name} closed /></div>
          ))}
        </section>
      )}
    </div>
  );
}

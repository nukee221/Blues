'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { locateCoursesNow } from '@/actions/courseFinder';

/** Admin › Courses: look up location, town and yards for courses that have none (GolfCourseAPI, 2 calls a course). */
export default function LocateCoursesButton() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} className="min-h-[44px] w-full rounded border px-3 font-semibold" onClick={() => start(async () => {
        const r = await locateCoursesNow();
        setMsg(r.ok ? `Checked ${r.data.checked}, matched ${r.data.matched}` : r.error);
        if (r.ok) router.refresh();
      })}>{pending ? 'Looking up…' : 'Look up locations and yards'}</button>
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

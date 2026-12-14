import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import LocateCoursesButton from '@/components/LocateCoursesButton';
import { courseChecklist, type ChecklistRow } from '@/lib/courseChecklistServer';
import { GROUP_TEXT, type CheckGroup } from '@/lib/courseChecklist';

export const dynamic = 'force-dynamic';

const GROUPS: CheckGroup[] = ['info', 'map', 'complete'];

/**
 * Admin › Courses, sorted (Stephen, 2026-12-14): three buttons with counts (Needs information, Needs holes marked,
 * Complete); each row says what is missing. Courses players have used come first, then area by area.
 */
export default async function CoursesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireCommissioner();
  const sp = await searchParams;
  const show: CheckGroup = GROUPS.includes(sp.show as CheckGroup) ? (sp.show as CheckGroup) : 'info';
  const { rows, closed } = await courseChecklist(createAdminClient());
  const mine = rows.filter((r) => r.group === show)
    .sort((a, b) => a.areaOrder - b.areaOrder || a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
  const sections: [string, ChecklistRow[]][] = [];
  const played = mine.filter((r) => r.played);
  if (played.length) sections.push(['Played by your players', played]);
  for (const r of mine.filter((x) => !x.played)) {
    const last = sections.length > (played.length ? 1 : 0) ? sections[sections.length - 1] : undefined;
    if (last?.[0] === r.area) last[1].push(r);
    else sections.push([r.area, [r]]);
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Courses</h1>
      <Link href="/admin/courses/new" className="flex min-h-[44px] items-center justify-center rounded bg-green-700 px-4 font-semibold text-white">
        Add course
      </Link>
      <Link href="/admin/courses/library" className="flex min-h-[44px] items-center justify-center rounded border px-4 font-semibold">
        Course library (state by state)
      </Link>
      <Link href="/admin/courses/golfcore" className="flex min-h-[44px] items-center justify-center rounded border px-4 font-semibold">
        Check courses with GolfCore
      </Link>
      <LocateCoursesButton />
      <nav aria-label="Course groups" className="grid grid-cols-3 gap-2">
        {GROUPS.map((g) => {
          const on = g === show;
          return (
            <Link key={g} href={`?show=${g}`} aria-current={on ? 'page' : undefined}
              className={`flex min-h-[64px] flex-col items-center justify-center rounded border-2 p-2 text-center text-sm font-semibold ${on ? 'border-green-700 bg-green-50 underline' : 'border-gray-300'}`}>
              <span className="text-xl">{rows.filter((r) => r.group === g).length}</span>
              <span>{on ? '✓ ' : ''}{GROUP_TEXT[g]}</span>
            </Link>
          );
        })}
      </nav>
      <h2 className="text-lg font-bold">{GROUP_TEXT[show]} ({mine.length})</h2>
      {!mine.length && <p className="text-gray-600">None.</p>}
      {sections.map(([title, list]) => (
        <section key={title} aria-label={title} className="space-y-2">
          <h3 className="font-semibold text-gray-700">{title}</h3>
          <ul className="space-y-2">
            {list.map((c) => (
              <li key={c.id} data-testid="course-row">
                <Link href={show === 'map' ? `/admin/courses/${c.id}/map` : `/admin/courses/${c.id}`} className="block min-h-[44px] rounded border p-3">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">{c.name}</span>
                    {c.city && <span className="text-sm text-gray-600">{c.city}</span>}
                    {c.played && <span className="rounded border border-gray-500 px-1 text-xs font-semibold">Played</span>}
                  </div>
                  {c.missing.length > 0 && <ul className="mt-1 list-disc pl-5 text-sm">{c.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {closed > 0 && <p className="text-sm text-gray-600">{closed} closed {closed === 1 ? 'course is' : 'courses are'} not shown.</p>}
    </div>
  );
}

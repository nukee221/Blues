import type { SupabaseClient } from '@supabase/supabase-js';
import { allRows } from '@/lib/allRows';
import { checkCourse, type CheckCourse, type CheckGroup } from '@/lib/courseChecklist';
import { partsByWeek } from '@/lib/courseLibrary';
import { LIBRARY } from '@/data/courseLibrary';

export type ChecklistRow = { id: string; name: string; city: string | null; area: string; areaOrder: number; played: boolean; group: CheckGroup; missing: string[] };

type CourseRow = Omit<CheckCourse, 'points' | 'tees'> & {
  id: string; name: string; city: string | null; state: string | null; closed_at: string | null;
  tees: (CheckCourse['tees'][number] & { id: string })[];
};

/** Every open course, its group and what is missing, its library area, and whether players have used it. */
export async function courseChecklist(admin: SupabaseClient): Promise<{ rows: ChecklistRow[]; closed: number }> {
  const [courses, points, lib, rounds, casual] = await Promise.all([
    allRows<CourseRow>((a, b) => admin.from('courses')
      .select('id, name, city, state, lat, lon, closed_at, tees(id, name, rating, slope, par, holes(number, par, stroke_index))').order('name').range(a, b)),
    allRows<{ course_id: string; hole: number; kind: string }>((a, b) => admin.from('course_points').select('course_id, hole, kind').range(a, b)),
    allRows<{ course_id: string | null; state: string; part: number }>((a, b) => admin.from('course_library').select('course_id, state, part').not('course_id', 'is', null).range(a, b)),
    allRows<{ tee_id: string }>((a, b) => admin.from('rounds').select('tee_id').range(a, b)),
    allRows<{ tee_id: string }>((a, b) => admin.from('casual_rounds').select('tee_id').range(a, b)),
  ]);
  const pts = new Map<string, { hole: number; kind: string }[]>();
  for (const p of points) pts.set(p.course_id, [...(pts.get(p.course_id) ?? []), p]);
  const used = new Set([...rounds, ...casual].map((r) => r.tee_id));
  // Areas in the order the library works through them (Huntsville first), then any other state.
  const weeks = partsByWeek(LIBRARY);
  const areaOf = new Map<string, { area: string; order: number }>();
  for (const r of lib) {
    const i = weeks.findIndex((w) => w.lib.state === r.state && w.part.part === r.part);
    if (i < 0 || !r.course_id || areaOf.has(r.course_id)) continue;
    areaOf.set(r.course_id, { area: `${weeks[i]!.lib.name} ${r.part}: ${weeks[i]!.part.name}`, order: i });
  }
  const stateName = new Map(LIBRARY.map((l) => [l.state, l.name]));
  const rows: ChecklistRow[] = [];
  let closed = 0;
  for (const c of courses) {
    if (c.closed_at) { closed++; continue; }
    const where = areaOf.get(c.id) ?? { area: c.state ? `${stateName.get(c.state) ?? c.state}: not in the library` : 'Other courses', order: weeks.length + (c.state ? 0 : 1) };
    rows.push({
      id: c.id, name: c.name, city: c.city, area: where.area, areaOrder: where.order,
      played: c.tees.some((t) => used.has(t.id)),
      ...checkCourse({ lat: c.lat, lon: c.lon, tees: c.tees, points: pts.get(c.id) ?? [] }),
    });
  }
  return { rows, closed };
}

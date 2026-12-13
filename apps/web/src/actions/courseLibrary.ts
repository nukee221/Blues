'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { runCourseLibrary, type LibraryRun } from '@/lib/courseLibraryServer';
import { todayCentral } from '@/lib/goalsServer';
import { coursesChanged } from '@/lib/remember';

/** Commissioner: run the course library now (up to 4 courses, within its daily share of lookups). */
export async function runLibraryNow(): Promise<ActionResult<LibraryRun>> {
  await requireCommissioner();
  return toResult(async () => {
    const r = await runCourseLibrary(createAdminClient(), todayCentral(), 4);
    revalidatePath('/admin/courses/library');
    revalidatePath('/rounds/new');
    coursesChanged();
    return r;
  });
}

/** Commissioner: mark a course closed (hidden from Start a round; past rounds kept) or open again. */
/**
 * Commissioner: a course in the app is the same course as a library name (Stephen, 2026-12-13: Burningtree, Goose Pond
 * Plantation). If the library added its own copy, the two become one with merge_courses: the library's copy is kept (its
 * tees come from the course database), takes the app course's name, and the app course's tees move over marked
 * "(old card)" with every past round unchanged. Otherwise the library name is just linked to the app course.
 */
export async function sameAsLibraryCourse(courseId: string, rowId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const keepName = z.string().uuid().parse(courseId);
    const { data: here } = await admin.from('courses').select('id, name').eq('id', keepName).maybeSingle();
    const { data: row } = await admin.from('course_library').select('id, course_id').eq('id', z.string().uuid().parse(rowId)).maybeSingle();
    if (!here || !row) throw new ActionError(ACT.lookupUnavailable, 'That course is no longer there');
    if (row.course_id && row.course_id !== here.id) {
      const { error } = await admin.rpc('merge_courses', { p_keep: row.course_id, p_drop: here.id, p_actor: player.id, p_tee_suffix: '(old card)' });
      if (error) throw new ActionError(ACT.lookupUnavailable, `Could not merge: ${error.message}`);
      await admin.from('courses').update({ name: here.name }).eq('id', row.course_id);
    } else {
      await admin.from('course_library').update({ status: 'linked', course_id: here.id }).eq('id', row.id);
    }
    revalidatePath('/admin/courses/library');
    revalidatePath('/rounds/new');
    coursesChanged();
    return null;
  });
}

/**
 * Commissioner: Still open? → "Keep, it's open" (Stephen, 2026-12-13: Gunter's Landing is its own course, not Sunset
 * Landing). Records the course in its library part as linked, so it leaves the list. Costs no lookups.
 */
export async function keepCourseOpen(courseId: string, state: string, part: number): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data: here } = await admin.from('courses').select('id, name, city').eq('id', z.string().uuid().parse(courseId)).maybeSingle();
    if (!here) throw new ActionError(ACT.lookupUnavailable, 'That course is no longer there');
    const row = { state: z.string().min(2).max(40).parse(state), part: z.number().int().min(1).max(12).parse(part), name: here.name as string, city: (here.city as string | null) ?? null, source: 'list', status: 'linked', course_id: here.id, note: 'Kept open by the commissioner' };
    const { data: same } = await admin.from('course_library').select('id').eq('state', row.state).eq('part', row.part).ilike('name', row.name).maybeSingle();
    const { error } = same
      ? await admin.from('course_library').update({ status: 'linked', course_id: here.id, note: row.note }).eq('id', same.id)
      : await admin.from('course_library').insert(row);
    if (error) throw new ActionError(ACT.lookupUnavailable, `Could not save: ${error.message}`);
    revalidatePath('/admin/courses/library');
    return null;
  });
}

export async function setCourseClosed(courseId: string, closed: boolean): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const { error } = await createAdminClient().from('courses').update({ closed_at: closed ? new Date().toISOString() : null }).eq('id', z.string().uuid().parse(courseId));
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Closing courses needs migration 0081 first');
    revalidatePath('/admin/courses/library');
    revalidatePath('/rounds/new');
    coursesChanged();
    return null;
  });
}

const Part = z.object({ state: z.string().min(2).max(3), part: z.number().int().min(1).max(12) });

/** Commissioner: the list of a held part looks right: start its lookups (Stephen, 2026-12-13). */
export async function startLibraryPart(state: string, part: number): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const p = Part.parse({ state, part });
    const { error } = await createAdminClient().from('course_library').update({ status: 'queued' }).eq('state', p.state).eq('part', p.part).eq('status', 'held');
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Could not start this part');
    revalidatePath('/admin/courses/library');
    return null;
  });
}

/** Commissioner: take a course not yet looked up off the list (closed, a range, a duplicate), or put it back. */
/**
 * Commissioner: a library course has a new name, or is really several courses (Stephen, 2026-12-13: Robert Trent Jones
 * at the Shoals is The Shoals – Fighting Joe and The Shoals – Schoolmaster). The old name is kept as removed (so the
 * list doesn't bring it back) with a note; each new name joins the part in the old one's place, waiting like it was.
 * Only for courses not found yet (waiting, held, or not in the course database).
 */
const FOUND = ['linked', 'added', 'incomplete'];

export async function renameLibraryRow(id: string, newNames: string): Promise<ActionResult<{ added: number }>> {
  await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const names = [...new Set(newNames.split(/\n|;/).map((n) => n.replace(/\s+/g, ' ').trim()).filter(Boolean))];
    if (!names.length) throw new ActionError(ACT.lookupUnavailable, 'Type the new name');
    if (names.length > 6 || names.some((n) => n.length > 100)) throw new ActionError(ACT.lookupUnavailable, 'Up to 6 names, each up to 100 letters');
    const { data: row } = await admin.from('course_library').select('state, part, name, status, city, lat, lon, access, course_id').eq('id', z.string().uuid().parse(id)).maybeSingle();
    if (!row) throw new ActionError(ACT.lookupUnavailable, 'That course is no longer in the library');
    if (FOUND.includes(row.status as string) && row.course_id) {
      // Found already (Stephen, 2026-12-13: Cullman Golf Course): the course in the app takes the new name. The library
      // row keeps the old one, so the list doesn't queue it again.
      if (names.length > 1) throw new ActionError(ACT.lookupUnavailable, 'A course already in the app takes one new name');
      const { error: e1 } = await admin.from('courses').update({ name: names[0] }).eq('id', row.course_id);
      if (e1) throw new ActionError(ACT.lookupUnavailable, `Could not rename: ${e1.message}`);
      await admin.from('course_library').update({ note: `Now called ${names[0]}` }).eq('id', id);
      revalidatePath('/admin/courses/library');
      revalidatePath('/rounds/new');
      coursesChanged();
      return { added: 0 };
    }
    if (!['held', 'queued', 'no_match'].includes(row.status as string)) throw new ActionError(ACT.lookupUnavailable, 'This course can’t be renamed here');
    const { data: same } = await admin.from('course_library').select('name').eq('state', row.state).eq('part', row.part);
    const have = new Set(((same ?? []) as { name: string }[]).map((r) => r.name.toLowerCase()));
    const fresh = names.filter((n) => !have.has(n.toLowerCase()));
    const status = row.status === 'held' ? 'held' : 'queued';
    if (fresh.length) {
      const { error } = await admin.from('course_library').insert(fresh.map((name) => ({
        state: row.state, part: row.part, name, city: row.city, lat: row.lat, lon: row.lon, source: 'list', access: row.access, status,
        note: `Was ${row.name}`,
      })));
      if (error) throw new ActionError(ACT.lookupUnavailable, `Could not save: ${error.message}`);
    }
    const { error } = await admin.from('course_library').update({ status: 'removed', note: `New name: ${names.join(' · ')}` }).eq('id', id);
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Renaming needs migration 0095 first');
    revalidatePath('/admin/courses/library');
    return { added: fresh.length };
  });
}

export async function setLibraryRowRemoved(id: string, removed: boolean): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data: row } = await admin.from('course_library').select('state, part, status, course_id, note').eq('id', z.string().uuid().parse(id)).maybeSingle();
    if (!row) throw new ActionError(ACT.lookupUnavailable, 'That course is no longer in the library');
    // Any course can come off now (Stephen, 2026-12-13: "Golf Panama"). One already in the app is hidden from Start a round
    // (closed, past rounds kept) and Put back reopens it, so no lookup is spent again.
    const courseId = row.course_id as string | null;
    let status = 'removed';
    let note = row.note as string | null;
    if (!removed) {
      const was = /^Removed by the commissioner \(was (\w+)\)$/.exec(note ?? '')?.[1];
      if (courseId) status = was && was !== 'removed' ? was : 'linked';
      else if (was && !['held', 'queued'].includes(was)) status = was;
      else {
        const { count } = await admin.from('course_library').select('id', { head: true, count: 'exact' }).eq('state', row.state).eq('part', row.part).eq('status', 'held');
        status = count ? 'held' : 'queued';
      }
      if (was) note = null;
    } else if (row.status === 'removed') return null;
    else if (courseId || !['held', 'queued'].includes(row.status)) note = `Removed by the commissioner (was ${row.status})`;
    const { error } = await admin.from('course_library').update({ status, note }).eq('id', id);
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Removing courses needs migration 0095 first');
    if (courseId) {
      await admin.from('courses').update({ closed_at: removed ? new Date().toISOString() : null }).eq('id', courseId);
      revalidatePath('/rounds/new');
      coursesChanged();
    }
    revalidatePath('/admin/courses/library');
    return null;
  });
}

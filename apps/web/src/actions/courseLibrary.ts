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
export async function setLibraryRowRemoved(id: string, removed: boolean): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data: row } = await admin.from('course_library').select('state, part, status').eq('id', z.string().uuid().parse(id)).maybeSingle();
    if (!row) throw new ActionError(ACT.lookupUnavailable, 'That course is no longer in the library');
    let status = 'removed';
    if (!removed) {
      const { count } = await admin.from('course_library').select('id', { head: true, count: 'exact' }).eq('state', row.state).eq('part', row.part).eq('status', 'held');
      status = count ? 'held' : 'queued';
    } else if (row.status !== 'held' && row.status !== 'queued') throw new ActionError(ACT.lookupUnavailable, 'Only courses not looked up yet can be removed');
    const { error } = await admin.from('course_library').update({ status }).eq('id', id);
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Removing courses needs migration 0095 first');
    revalidatePath('/admin/courses/library');
    return null;
  });
}

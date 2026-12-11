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

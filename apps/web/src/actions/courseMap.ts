'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { usgsElevationFt } from '@/lib/elevation';

const point = z.object({
  courseId: z.string().uuid(),
  hole: z.number().int().min(1).max(18),
  kind: z.enum(['tee', 'green', 'front', 'back']),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export type SavedPoint = { hole: number; kind: 'tee' | 'green' | 'front' | 'back'; lat: number; lon: number; elevFt: number | null };

/** Commissioner taps a hole's tee or green on the map: saved with its USGS elevation (looked up once, here). */
export async function setCoursePoint(input: z.input<typeof point>): Promise<ActionResult<SavedPoint>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const p = point.parse(input);
    const admin = createAdminClient();
    const { data: course } = await admin.from('courses').select('id').eq('id', p.courseId).maybeSingle();
    if (!course) throw new ActionError(ACT.notFound, 'Course not found');
    const { data: before } = await admin.from('course_points').select('lat, lon, elev_ft').eq('course_id', p.courseId).eq('hole', p.hole).eq('kind', p.kind).maybeSingle();
    const elevFt = await usgsElevationFt(p.lat, p.lon);
    const row = { course_id: p.courseId, hole: p.hole, kind: p.kind, lat: p.lat, lon: p.lon, elev_ft: elevFt, osm_way: null, confidence: null, note: null, updated_at: new Date().toISOString() };
    const { error } = await admin.from('course_points').upsert(row, { onConflict: 'course_id,hole,kind' });
    if (error) throw new Error(error.message);
    if (!before) {
      const { data: c } = await admin.from('courses').select('lat').eq('id', p.courseId).single();
      if (c?.lat == null) await admin.from('courses').update({ lat: p.lat, lon: p.lon }).eq('id', p.courseId);
    }
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_point', entity_id: p.courseId, before: before ?? null, after: { hole: p.hole, kind: p.kind, lat: p.lat, lon: p.lon, elev_ft: elevFt } });
    return { hole: p.hole, kind: p.kind, lat: p.lat, lon: p.lon, elevFt };
  });
}

/** Centre the map on a course (the commissioner's location, or typed coordinates) before placing holes. */
export async function setCourseCenter(courseId: string, lat: number, lon: number): Promise<ActionResult<null>> {
  await requireCommissioner();
  return toResult(async () => {
    const p = z.object({ courseId: z.string().uuid(), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).parse({ courseId, lat, lon });
    const { error } = await createAdminClient().from('courses').update({ lat: p.lat, lon: p.lon }).eq('id', p.courseId);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Look up elevation again for points saved without one (USGS was down). */
export async function fillElevations(courseId: string): Promise<ActionResult<{ filled: number }>> {
  await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const { data } = await admin.from('course_points').select('hole, kind, lat, lon').eq('course_id', z.string().uuid().parse(courseId)).is('elev_ft', null);
    let filled = 0;
    for (const p of (data ?? []) as { hole: number; kind: string; lat: number; lon: number }[]) {
      const ft = await usgsElevationFt(p.lat, p.lon);
      if (ft === null) continue;
      await admin.from('course_points').update({ elev_ft: ft }).eq('course_id', courseId).eq('hole', p.hole).eq('kind', p.kind);
      filled++;
    }
    return { filled };
  });
}

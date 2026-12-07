'use server';
import { z } from 'zod';
import { getCurrentPlayer, requireCommissioner, requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { overpassQuery, parseOverpass } from '@/lib/holeMap';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

/**
 * Commissioner: bring in this course's green, bunker and water outlines from OpenStreetMap (Overpass, no key), replacing
 * the last import. Needs the course's map centre. Holes are matched when a card is shown (lib/courseGeo).
 */
export async function importCourseFeatures(courseId: string): Promise<ActionResult<{ green: number; bunker: number; water: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(courseId);
    const admin = createAdminClient();
    const { data: c } = await admin.from('courses').select('lat, lon').eq('id', id).maybeSingle();
    if (c?.lat == null || c?.lon == null) throw new ActionError(ACT.invalid, 'Place the course on the map first');
    let json: unknown = null;
    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: overpassQuery({ lat: Number(c.lat), lon: Number(c.lon) }) }), headers: { 'User-Agent': 'GolfFormatClub hole map' }, signal: AbortSignal.timeout(60_000), cache: 'no-store' });
        if (res.ok) { json = await res.json(); break; }
      } catch (e) {
        console.warn('[hole map] Overpass failed', url, e instanceof Error ? e.message : e);
      }
    }
    if (!json) throw new ActionError(ACT.lookupUnavailable, 'OpenStreetMap didn’t answer. Try again in a minute.');
    const features = parseOverpass(json);
    const del = await admin.from('course_features').delete().eq('course_id', id).eq('source', 'osm');
    if (del.error) throw new ActionError(ACT.lookupUnavailable, 'The hole map needs migration 0078 first');
    if (features.length) {
      const { error } = await admin.from('course_features').insert(features.map((f) => ({ course_id: id, kind: f.kind, ring: f.ring, osm_way: f.osmWay ?? null, source: 'osm' })));
      if (error) throw new Error(error.message);
    }
    const n = (k: string) => features.filter((f) => f.kind === k).length;
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_features', entity_id: id, before: null, after: { green: n('green'), bunker: n('bunker'), water: n('water') } });
    return { green: n('green'), bunker: n('bunker'), water: n('water') };
  });
}

/** My private notes for a course, by hole; null when signed out or before 0078. */
export async function myHoleNotes(courseId: string): Promise<Record<number, string> | null> {
  const me = await getCurrentPlayer();
  if (!me?.player || !z.string().uuid().safeParse(courseId).success) return null;
  const { data, error } = await createAdminClient().from('hole_notes').select('hole, body').eq('player_id', me.player.id).eq('course_id', courseId);
  if (error) return null;
  return Object.fromEntries(((data ?? []) as { hole: number; body: string }[]).map((n) => [n.hole, n.body]));
}

/** Save (or, when empty, delete) my private note for one hole. Only I ever see it. */
export async function saveHoleNote(courseId: string, hole: number, body: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const p = z.object({ courseId: z.string().uuid(), hole: z.number().int().min(1).max(18), body: z.string().max(500) }).parse({ courseId, hole, body: body.trim() });
    const admin = createAdminClient();
    const { error } = p.body
      ? await admin.from('hole_notes').upsert({ player_id: player.id, course_id: p.courseId, hole: p.hole, body: p.body, updated_at: new Date().toISOString() })
      : await admin.from('hole_notes').delete().eq('player_id', player.id).eq('course_id', p.courseId).eq('hole', p.hole);
    if (error) throw new Error(error.message);
    return null;
  });
}

'use server';
import { z } from 'zod';
import { getCurrentPlayer, requireCommissioner, requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { osmHolePoints, overpassQuery, parseHoleLines, parseOverpass, type OsmHole } from '@/lib/holeMap';
import { yardsBetween } from '@/lib/geo';
import { usgsElevationsFt } from '@/lib/elevation';
import { recentreCourse } from '@/lib/courseGeo';
import { coursesChanged } from '@/lib/remember';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

/**
 * Commissioner: bring in this course's green, bunker and water outlines from OpenStreetMap (Overpass, no key), replacing
 * the last import. Needs the course's map centre. Holes are matched when a card is shown (lib/courseGeo).
 */
export type HolePreview = OsmHole & { have: { tee: boolean; green: boolean } };

export async function importCourseFeatures(courseId: string): Promise<ActionResult<{ green: number; bunker: number; water: number; holes: HolePreview[]; twice: number[] }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(courseId);
    const admin = createAdminClient();
    const { data: c } = await admin.from('courses').select('lat, lon').eq('id', id).maybeSingle();
    if (c?.lat == null || c?.lon == null) throw new ActionError(ACT.invalid, 'Place the course on the map first');
    let json: unknown = process.env.OSM_FAKE === '1' ? JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'overpass-course.json'), 'utf8')) : null;
    for (const url of json ? [] : OVERPASS) {
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: overpassQuery({ lat: Number(c.lat), lon: Number(c.lon) }) }), headers: { 'User-Agent': 'GolfFormatClub hole map' }, signal: AbortSignal.timeout(60_000), cache: 'no-store' });
        if (res.ok) { json = await res.json(); break; }
      } catch (e) {
        console.warn('[hole map] Overpass failed', url, e instanceof Error ? e.message : e);
      }
    }
    if (!json) throw new ActionError(ACT.lookupUnavailable, 'OpenStreetMap didn’t answer. Try again in a minute.');
    const features = parseOverpass(json);
    // Keep the commissioner's hole choices (0093) across a re-import: same OpenStreetMap outline, same hole.
    const kept = await admin.from('course_features').select('osm_way, hole').eq('course_id', id).eq('source', 'osm').not('hole', 'is', null);
    const holeOf = new Map(((kept.error ? [] : kept.data ?? []) as { osm_way: number | null; hole: number }[]).filter((x) => x.osm_way != null).map((x) => [Number(x.osm_way), x.hole]));
    const del = await admin.from('course_features').delete().eq('course_id', id).eq('source', 'osm');
    if (del.error) throw new ActionError(ACT.lookupUnavailable, 'The hole map needs migration 0078 first');
    if (features.length) {
      const { error } = await admin.from('course_features').insert(features.map((f) => {
        const hole = f.osmWay != null ? holeOf.get(f.osmWay) : undefined;
        return { course_id: id, kind: f.kind, ring: f.ring, osm_way: f.osmWay ?? null, source: 'osm', ...(hole !== undefined ? { hole } : {}) };
      }));
      if (error) throw new Error(error.message);
    }
    const n = (k: string) => features.filter((f) => f.kind === k).length;
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_features', entity_id: id, before: null, after: { green: n('green'), bunker: n('bunker'), water: n('water') } });
    // Numbered hole lines (golf=hole): a preview of tee and green points; nothing is placed until confirmed.
    const { holes, twice } = osmHolePoints(parseHoleLines(json), features);
    const { data: pts } = await admin.from('course_points').select('hole, kind').eq('course_id', id);
    const have = new Set(((pts ?? []) as { hole: number; kind: string }[]).map((x) => `${x.hole}-${x.kind}`));
    return { green: n('green'), bunker: n('bunker'), water: n('water'), twice, holes: holes.map((h) => ({ ...h, have: { tee: have.has(`${h.hole}-tee`), green: have.has(`${h.hole}-green`) } })) };
  });
}

const ll = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });

/**
 * Commissioner confirmed the preview: place the OpenStreetMap tee and green points on holes that don't have one yet
 * (points already placed stay as they are), with their USGS elevation.
 */
export async function saveOsmHolePoints(courseId: string, holes: { hole: number; tee: { lat: number; lon: number }; green: { lat: number; lon: number } }[]): Promise<ActionResult<{ placed: number; kept: number; noElev: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(courseId);
    const list = z.array(z.object({ hole: z.number().int().min(1).max(18), tee: ll, green: ll })).min(1).max(18).parse(holes);
    const admin = createAdminClient();
    const { data: c } = await admin.from('courses').select('lat, lon').eq('id', id).maybeSingle();
    if (c?.lat == null || c?.lon == null) throw new ActionError(ACT.invalid, 'Place the course on the map first');
    const centre = { lat: Number(c.lat), lon: Number(c.lon) };
    if (list.some((h) => yardsBetween(centre, h.tee) > 3500 || yardsBetween(centre, h.green) > 3500)) throw new ActionError(ACT.invalid, 'Those points are too far from the course');
    const { data: pts } = await admin.from('course_points').select('hole, kind').eq('course_id', id);
    const have = new Set(((pts ?? []) as { hole: number; kind: string }[]).map((x) => `${x.hole}-${x.kind}`));
    const rows = list.flatMap((h) => (['tee', 'green'] as const).filter((k) => !have.has(`${h.hole}-${k}`)).map((k) => ({ hole: h.hole, kind: k, ...h[k] })));
    const kept = list.length * 2 - rows.length;
    if (!rows.length) return { placed: 0, kept, noElev: 0 };
    const now = new Date().toISOString();
    // Save the points first (so a slow USGS can't lose them), then their heights a few at a time.
    const { error } = await admin.from('course_points').insert(rows.map((r) => ({
      course_id: id, hole: r.hole, kind: r.kind, lat: r.lat, lon: r.lon, elev_ft: null,
      osm_way: null, confidence: 'medium', note: 'From the OpenStreetMap hole line', updated_at: now,
    })));
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_point', entity_id: id, before: null, after: { source: 'osm_hole_lines', placed: rows.map((r) => `${r.hole}-${r.kind}`), kept } });
    const ft = process.env.OSM_FAKE === '1' ? rows.map(() => null) : await usgsElevationsFt(rows, 4, 40_000);
    await Promise.all(rows.map((r, i) => (ft[i] === null ? null : admin.from('course_points').update({ elev_ft: ft[i] }).eq('course_id', id).eq('hole', r.hole).eq('kind', r.kind))));
    const noElev = ft.filter((v) => v === null).length;
    return { placed: rows.length, kept, noElev };
  });
}

const NEEDS_0093 = 'Choosing holes for outlines needs database update 0093 first (Builder runs it).';
const MAX_YDS = 3500;

/**
 * Commissioner traced an outline on the Course map (GPS plan step 4): a green for the chosen hole, or a bunker or water.
 * Saved as source 'admin', so an OpenStreetMap re-import never removes it. A new green trace for a hole replaces the
 * last traced green for that hole.
 */
export async function saveTracedFeature(courseId: string, kind: 'green' | 'bunker' | 'water', ring: [number, number][], hole: number | null): Promise<ActionResult<{ id: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const p = z.object({
      courseId: z.string().uuid(),
      kind: z.enum(['green', 'bunker', 'water']),
      ring: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(3).max(80),
      hole: z.number().int().min(1).max(18).nullable(),
    }).parse({ courseId, kind, ring, hole });
    if (p.kind === 'green' && p.hole === null) throw new ActionError(ACT.invalid, 'Pick the hole first');
    const admin = createAdminClient();
    // A course spot far from its own holes (say "Use my location" at home) moves onto them first.
    if (await recentreCourse(admin, p.courseId, player.id)) coursesChanged();
    const { data: c } = await admin.from('courses').select('lat, lon').eq('id', p.courseId).maybeSingle();
    if (c?.lat == null || c?.lon == null) throw new ActionError(ACT.invalid, 'Place the course on the map first');
    const centre = { lat: Number(c.lat), lon: Number(c.lon) };
    if (p.ring.some(([lat, lon]) => yardsBetween(centre, { lat, lon }) > MAX_YDS)) throw new ActionError(ACT.invalid, 'That outline is too far from the course');
    const closed: [number, number][] = [...p.ring, p.ring[0]!];
    const forHole = p.kind === 'green' ? p.hole : null;
    if (forHole !== null) {
      const old = await admin.from('course_features').delete().eq('course_id', p.courseId).eq('source', 'admin').eq('kind', 'green').eq('hole', forHole);
      if (old.error) throw new ActionError(ACT.lookupUnavailable, NEEDS_0093);
      await admin.from('course_features').update({ hole: null }).eq('course_id', p.courseId).eq('kind', 'green').eq('hole', forHole);
    }
    const { data, error } = await admin.from('course_features').insert({ course_id: p.courseId, kind: p.kind, ring: closed, osm_way: null, source: 'admin', hole: forHole }).select('id').single();
    if (error) throw new ActionError(ACT.lookupUnavailable, NEEDS_0093);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_features', entity_id: p.courseId, before: null, after: { traced: p.kind, hole: forHole, points: p.ring.length, id: data.id } });
    return { id: Number(data.id) };
  });
}

/**
 * Commissioner picked a green outline (GPS plan step 3): it is hole N's green (any other green chosen for N lets go),
 * "not a hole's green" (0, e.g. a practice green), or back to matching by the green point (null).
 */
export async function setFeatureHole(courseId: string, featureId: number, hole: number | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const p = z.object({ courseId: z.string().uuid(), featureId: z.number().int().positive(), hole: z.number().int().min(0).max(18).nullable() }).parse({ courseId, featureId, hole });
    const admin = createAdminClient();
    const { data: f, error: e1 } = await admin.from('course_features').select('id, kind, hole').eq('id', p.featureId).eq('course_id', p.courseId).maybeSingle();
    if (e1) throw new ActionError(ACT.lookupUnavailable, NEEDS_0093);
    if (!f) throw new ActionError(ACT.notFound, 'Outline not found');
    if (f.kind !== 'green') throw new ActionError(ACT.invalid, 'Only greens belong to a hole');
    if (p.hole) await admin.from('course_features').update({ hole: null }).eq('course_id', p.courseId).eq('kind', 'green').eq('hole', p.hole).neq('id', p.featureId);
    const { error } = await admin.from('course_features').update({ hole: p.hole }).eq('id', p.featureId);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_features', entity_id: p.courseId, before: { id: f.id, hole: f.hole }, after: { id: f.id, hole: p.hole } });
    return null;
  });
}

/** Commissioner deletes an outline they traced (OpenStreetMap ones are marked "not a hole's green" instead). */
export async function deleteTracedFeature(courseId: string, featureId: number): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const p = z.object({ courseId: z.string().uuid(), featureId: z.number().int().positive() }).parse({ courseId, featureId });
    const admin = createAdminClient();
    const { data: f } = await admin.from('course_features').select('id, kind, source, ring').eq('id', p.featureId).eq('course_id', p.courseId).maybeSingle();
    if (!f) throw new ActionError(ACT.notFound, 'Outline not found');
    if (f.source !== 'admin') throw new ActionError(ACT.invalid, 'Only outlines you traced can be deleted');
    const { error } = await admin.from('course_features').delete().eq('id', p.featureId);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_features', entity_id: p.courseId, before: { id: f.id, kind: f.kind, ring: f.ring }, after: null });
    return null;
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

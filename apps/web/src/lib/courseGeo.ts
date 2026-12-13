import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleGeo } from '@/lib/geo';
import { holeFeatures, type Feature } from '@/lib/holeMap';
import { mapStart } from '@/lib/courseCentre';

type PointRow = { hole: number; kind: 'tee' | 'green' | 'front' | 'back'; lat: number; lon: number; elev_ft: number | string | null };

/**
 * The course map behind a tee, by hole number; empty before migration 0060 or without a map. With 0078 each hole also
 * carries its green outline and nearby bunkers and water (matched here from the tee and green points) for the hole map.
 */
export async function courseGeoForTee(admin: SupabaseClient, teeId: string): Promise<Record<number, HoleGeo>> {
  const { data: tee } = await admin.from('tees').select('course_id').eq('id', teeId).maybeSingle();
  if (!tee) return {};
  const [{ data, error }, feats] = await Promise.all([
    admin.from('course_points').select('hole, kind, lat, lon, elev_ft').eq('course_id', tee.course_id),
    readFeatures(admin, tee.course_id as string),
  ]);
  if (error) return {};
  const out: Record<number, HoleGeo> = {};
  for (const p of (data ?? []) as PointRow[]) {
    const g = (out[p.hole] ??= { courseId: tee.course_id as string });
    if (p.kind === 'front' || p.kind === 'back') g[p.kind] = { lat: Number(p.lat), lon: Number(p.lon) };
    else g[p.kind] = { lat: Number(p.lat), lon: Number(p.lon), elevFt: p.elev_ft === null ? null : Number(p.elev_ft) };
  }
  const features = feats;
  if (features.length) {
    for (const [n, g] of Object.entries(out)) {
      if (!g.green) continue;
      const h = holeFeatures(g.tee, g.green, features, Number(n));
      g.greenRing = h.greenRing;
      g.hazards = h.hazards;
    }
  }
  return out;
}

type FeatureRow = { id: number; kind: Feature['kind']; ring: Feature['ring']; hole?: number | null; source: 'osm' | 'admin' };

/** A course's outlines with their chosen hole; before 0093 (no hole column) without it; before 0078, none. */
export async function readFeatures(admin: SupabaseClient, courseId: string): Promise<(Feature & { id: number })[]> {
  const q = (cols: string) => admin.from('course_features').select(cols).eq('course_id', courseId).order('id');
  let r = await q('id, kind, ring, hole, source');
  if (r.error) r = await q('id, kind, ring, source');
  if (r.error) return [];
  return ((r.data ?? []) as unknown as FeatureRow[]).map((x) => ({ id: x.id, kind: x.kind, ring: x.ring, hole: x.hole ?? null, source: x.source }));
}

/**
 * After a tee, green or outline is saved: a course with no saved spot, or one ~2 miles from its own holes (say "Use my
 * location" pressed at home), moves to the middle of its tees and greens. Its weather, "near me" and the map use it.
 * Returns true when it moved (the caller clears the remembered course list).
 */
export async function recentreCourse(admin: SupabaseClient, courseId: string, actorId: string): Promise<boolean> {
  const [{ data: c }, { data: pts }] = await Promise.all([
    admin.from('courses').select('lat, lon').eq('id', courseId).maybeSingle(),
    admin.from('course_points').select('lat, lon').eq('course_id', courseId).in('kind', ['tee', 'green']),
  ]);
  const spots = ((pts ?? []) as { lat: number; lon: number }[]).map((p) => ({ lat: Number(p.lat), lon: Number(p.lon) }));
  const saved = c?.lat != null && c?.lon != null ? { lat: Number(c.lat), lon: Number(c.lon) } : null;
  const to = mapStart(saved, spots);
  if (!to || (saved && to.lat === saved.lat && to.lon === saved.lon)) return false;
  const { error } = await admin.from('courses').update({ lat: to.lat, lon: to.lon }).eq('id', courseId);
  if (error) return false;
  await admin.from('audit_log').insert({ actor_player_id: actorId, entity: 'course', entity_id: courseId, before: saved, after: { ...to, why: 'moved to the middle of its tees and greens' } });
  return true;
}

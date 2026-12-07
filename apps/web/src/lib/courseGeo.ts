import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleGeo } from '@/lib/geo';
import { holeFeatures, type Feature } from '@/lib/holeMap';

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
    admin.from('course_features').select('kind, ring').eq('course_id', tee.course_id),
  ]);
  if (error) return {};
  const out: Record<number, HoleGeo> = {};
  for (const p of (data ?? []) as PointRow[]) {
    const g = (out[p.hole] ??= { courseId: tee.course_id as string });
    if (p.kind === 'front' || p.kind === 'back') g[p.kind] = { lat: Number(p.lat), lon: Number(p.lon) };
    else g[p.kind] = { lat: Number(p.lat), lon: Number(p.lon), elevFt: p.elev_ft === null ? null : Number(p.elev_ft) };
  }
  const features = feats.error ? [] : ((feats.data ?? []) as Feature[]);
  if (features.length) {
    for (const g of Object.values(out)) {
      if (!g.green) continue;
      const h = holeFeatures(g.tee, g.green, features);
      g.greenRing = h.greenRing;
      g.hazards = h.hazards;
    }
  }
  return out;
}

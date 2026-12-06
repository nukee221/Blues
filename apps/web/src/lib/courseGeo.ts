import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleGeo } from '@/lib/geo';

/** The course map behind a tee, by hole number; empty before migration 0060 or without a map. */
export async function courseGeoForTee(admin: SupabaseClient, teeId: string): Promise<Record<number, HoleGeo>> {
  const { data: tee } = await admin.from('tees').select('course_id').eq('id', teeId).maybeSingle();
  if (!tee) return {};
  const { data, error } = await admin.from('course_points').select('hole, kind, lat, lon, elev_ft').eq('course_id', tee.course_id);
  if (error) return {};
  const out: Record<number, HoleGeo> = {};
  for (const p of (data ?? []) as { hole: number; kind: 'tee' | 'green'; lat: number; lon: number; elev_ft: number | string | null }[]) {
    (out[p.hole] ??= {})[p.kind] = { lat: Number(p.lat), lon: Number(p.lon), elevFt: p.elev_ft === null ? null : Number(p.elev_ft) };
  }
  return out;
}

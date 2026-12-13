import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import CourseMapEditor, { type MapPoint, type PointKind } from '@/components/CourseMapEditor';
import { readFeatures } from '@/lib/courseGeo';
import { mapStart, sameFamily } from '@/lib/courseCentre';

export const dynamic = 'force-dynamic';
/** Room for the USGS elevation lookups (up to 40 s) in this page's actions. */
export const maxDuration = 60;

export default async function CourseMapPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: course } = await admin.from('courses').select('id, name, tees(id, holes(number, par))').eq('id', id).maybeSingle();
  if (!course) notFound();
  const [{ data: geo, error }, { data: pts }, feats] = await Promise.all([
    admin.from('courses').select('lat, lon').eq('id', id).maybeSingle(),
    admin.from('course_points').select('hole, kind, lat, lon, elev_ft, confidence, note').eq('course_id', id),
    readFeatures(admin, id),
  ]);
  const features = feats;
  const pars: Record<number, number> = {};
  for (const h of ((course.tees ?? [])[0]?.holes ?? []) as { number: number; par: number }[]) pars[h.number] = h.par;
  const initial: MapPoint[] = ((pts ?? []) as { hole: number; kind: PointKind; lat: number; lon: number; elev_ft: number | string | null; confidence: string | null; note: string | null }[])
    .map((p) => ({ hole: p.hole, kind: p.kind, lat: Number(p.lat), lon: Number(p.lon), elevFt: p.elev_ft === null ? null : Number(p.elev_ft), confidence: p.confidence, note: p.note }));
  const saved = !error && geo?.lat != null && geo?.lon != null ? { lat: Number(geo.lat), lon: Number(geo.lon) } : null;
  // Open on what's been placed (a saved spot far from it is ignored), else the saved spot (Stephen, Dec 2026: the map
  // opened at his home). Outline corners count when no tee or green is placed yet.
  const placedSpots = initial.filter((p) => p.kind === 'tee' || p.kind === 'green').map((p) => ({ lat: p.lat, lon: p.lon }));
  const spots = placedSpots.length ? placedSpots : features.map((f) => ({ lat: f.ring[0]![0], lon: f.ring[0]![1] }));
  const center = error ? null : mapStart(saved, spots);
  // Nothing yet: offer to start next to a course of the same name ("Goose Pond – Lake" for "Goose Pond – Plantation").
  let nearby: { name: string; lat: number; lon: number } | null = null;
  if (!center) {
    const { data: others } = await admin.from('courses').select('id, name, lat, lon').not('lat', 'is', null);
    const twin = ((others ?? []) as { id: string; name: string; lat: number; lon: number }[]).find((o) => o.id !== id && sameFamily(course.name as string, o.name));
    if (twin) nearby = { name: twin.name, lat: Number(twin.lat), lon: Number(twin.lon) };
  }
  const placed = new Set(initial.filter((p) => p.kind === 'tee' && initial.some((q) => q.hole === p.hole && q.kind === 'green')).map((p) => p.hole)).size;
  return (
    <div className="space-y-4">
      <Link href={`/admin/courses/${id}`} className="inline-flex min-h-[44px] items-center text-green-800">← {course.name}</Link>
      <div>
        <h1 className="text-2xl font-bold">Course map</h1>
        <p className="text-gray-600">{placed} of 18 holes placed. Each tee and green is saved with its elevation for GPS distances and “plays like” yardage.</p>
      </div>
      <CourseMapEditor courseId={id} center={center} nearby={nearby} pars={pars} initial={initial} features={features} />
    </div>
  );
}

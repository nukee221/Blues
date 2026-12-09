import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { golfCoreCourse, golfCoreReady, searchGolfCore } from '@/lib/golfCore';
import { canAdd, diffTee, gcTeeName, matchTee, oldImportName, sameTeeName, type GcCourse, type GcSummary } from '@/lib/golfCoreParse';
import { storedTees } from '@/lib/golfCoreServer';
import { searchName } from '@/lib/courseLibrary';
import GolfCoreReview, { type ReviewAdd, type ReviewTee } from '@/components/GolfCoreReview';
import { isPlaceholderRating } from '@/lib/leagueHandicap';

export const dynamic = 'force-dynamic';

type CourseRow = { id: string; name: string; lat: number | null; lon: number | null; golfcore_slug?: string | null; tees: { rating: number | string; slope: number; yards: number | null }[] };

/**
 * GolfCore check (commissioner): pick a course, find it on GolfCore (or use the one it's linked to), and compare every
 * tee. Nothing is saved until the commissioner ticks changes and presses Save. Each GolfCore call is one tap.
 */
export default async function GolfCorePage({ searchParams }: { searchParams: Promise<{ course?: string; q?: string; slug?: string }> }) {
  await requireCommissioner();
  const sp = await searchParams;
  const admin = createAdminClient();
  let res = await admin.from('courses').select('id, name, lat, lon, golfcore_slug, tees(rating, slope, yards)' as string).order('name');
  if (res.error) res = await admin.from('courses').select('id, name, lat, lon, tees(rating, slope, yards)' as string).order('name');
  const courses = (res.data ?? []) as unknown as CourseRow[];
  const ready = golfCoreReady();
  const course = courses.find((c) => c.id === sp.course) ?? null;

  if (!course) {
    return (
      <div className="space-y-4">
        <Link href="/admin/courses" className="inline-flex min-h-[44px] items-center text-green-800">← Courses</Link>
        <h1 className="text-2xl font-bold">Check courses with GolfCore</h1>
        {!ready && <p role="alert" className="rounded bg-yellow-100 p-2">GolfCore is not set up (no GOLFCORE_API_KEY). GolfCourseAPI still works.</p>}
        <p className="text-gray-700">Free plan: 500 lookups a month. Each search or course check is one lookup.</p>
        <ul className="space-y-2">
          {courses.map((c) => {
            const fake = c.tees.some((t) => isPlaceholderRating({ rating: Number(t.rating), slope: t.slope }));
            const noYards = c.tees.length > 0 && c.tees.every((t) => t.yards === null);
            return (
              <li key={c.id}>
                <Link href={`/admin/courses/golfcore?course=${c.id}`} className="block min-h-[44px] rounded border p-3" data-testid="gc-course">
                  <span className="font-semibold">{c.name}</span>
                  <span className="block text-sm text-gray-600">
                    {[fake && '72.0/113 placeholder rating', noYards && 'no yards', c.golfcore_slug && 'linked to GolfCore'].filter(Boolean).join(' · ') || 'looks complete'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const slug = sp.slug ?? course.golfcore_slug ?? null;
  let found: GcSummary[] | null = null;
  let gc: GcCourse | null = null;
  let error: string | null = null;
  try {
    if (ready && slug) gc = await golfCoreCourse(slug);
    else if (ready && sp.q) found = await searchGolfCore(sp.q, course.lat !== null && course.lon !== null ? { lat: Number(course.lat), lon: Number(course.lon) } : null);
  } catch (e) {
    error = e instanceof Error ? e.message : 'GolfCore is not answering right now.';
  }

  let tees: ReviewTee[] = [];
  let adds: ReviewAdd[] = [];
  if (gc) {
    const stored = await storedTees(admin, course.id);
    tees = stored.map((st) => {
      const m = matchTee(st, gc!.tees);
      return { stored: st, diff: m ? diffTee(st, m) : null };
    });
    adds = gc.tees.map((t) => {
      const name = gcTeeName(t);
      const same = stored.find((x) => sameTeeName(x.name, name));
      return { key: t.key, label: `${t.layout ? `${t.layout} · ` : ''}${name}`, rating: t.rating, slope: t.slope, yards: t.yards, holes: t.holes.length, problem: canAdd(t), renames: same?.name ?? null, renamedTo: same ? oldImportName(same.name, stored.map((x) => x.name)) : null };
    });
  }

  return (
    <div className="space-y-4">
      <Link href="/admin/courses/golfcore" className="inline-flex min-h-[44px] items-center text-green-800">← All courses</Link>
      <h1 className="text-2xl font-bold">{course.name}</h1>
      {!ready && <p role="alert" className="rounded bg-yellow-100 p-2">GolfCore is not set up (no GOLFCORE_API_KEY).</p>}
      {error && <p role="alert" className="rounded border-2 border-red-700 p-2 font-semibold text-red-800">{error}</p>}
      {ready && !gc && (
        <form className="space-y-2" action="/admin/courses/golfcore">
          <input type="hidden" name="course" value={course.id} />
          <label className="block text-sm">Search GolfCore for
            <input name="q" defaultValue={sp.q ?? searchName(course.name)} className="block min-h-[44px] w-full rounded border px-2 text-base" />
          </label>
          <button type="submit" className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white">Find on GolfCore (1 lookup)</button>
        </form>
      )}
      {found && (
        found.length === 0 ? <p>No GolfCore course found. Try a shorter name.</p> : (
          <ul className="space-y-2" aria-label="GolfCore results">
            {found.map((f) => (
              <li key={f.slug}>
                <Link href={`/admin/courses/golfcore?course=${course.id}&slug=${f.slug}`} className="block min-h-[44px] rounded border p-3">
                  <span className="font-semibold">{f.name}</span>
                  <span className="block text-sm text-gray-600">{[f.city, f.region, f.holes && `${f.holes} holes`, f.par && `par ${f.par}`].filter(Boolean).join(' · ')} · Compare (1 lookup)</span>
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
      {gc && (
        <>
          <p className="text-gray-700">
            Comparing with <strong>{gc.name}</strong>{gc.city ? ` (${gc.city})` : ''}.{' '}
            {sp.slug && course.golfcore_slug !== gc.slug && <Link href={`/admin/courses/golfcore?course=${course.id}`} className="text-green-800 underline">Not this course?</Link>}
          </p>
          <GolfCoreReview courseId={course.id} slug={gc.slug} linked={course.golfcore_slug === gc.slug} tees={tees} adds={adds} />
          {gc.url && <p className="text-xs text-gray-600">Course data from <a href={gc.url} target="_blank" rel="noopener noreferrer" className="underline">GolfCore</a></p>}
        </>
      )}
    </div>
  );
}

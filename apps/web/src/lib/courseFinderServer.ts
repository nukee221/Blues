import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getCourse, searchCourses, type LookupCourse } from '@/lib/golfCourseApi';
import { bestMatch, courseHistory, nearbyResults, sameTee, type CourseHistory, type FinderTee } from '@/lib/courseFinder';
import { trophyRounds } from '@/lib/trophiesServer';
import { HUNTSVILLE } from '@/lib/weatherServer';
import { createAdminClient } from '@/lib/supabase/admin';
import { COURSES_TAG, coursesChanged, remember } from '@/lib/remember';

type Admin = SupabaseClient;

export type FinderCourseRow = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  lat: number | null;
  lon: number | null;
  favorite: boolean;
  tees: FinderTee[];
  history: CourseHistory | null;
  /** GolfCore's page for the course (0087), for the credit line GolfCore's terms ask for. */
  golfcoreUrl?: string | null;
};

export type TeeRow = { id: string; name: string; par: number; rating: number | string; slope: number; yards?: number | null; holes: { number: number; par: number; yards?: number | null }[] };
export type CourseRow = { id: string; name: string; lat: number | null; lon: number | null; city?: string | null; state?: string | null; golfcore_url?: string | null; tees: TeeRow[] };

// The remembered course list keeps each hole as [number, par, yards] (a remembered copy must stay under 2 MB, and
// several hundred courses with every hole spelled out would not).
type PackedTee = Omit<TeeRow, 'holes'> & { h: [number, number, number | null][] };
type PackedCourse = Omit<CourseRow, 'tees'> & { tees: PackedTee[] };
export const pack = (rows: CourseRow[]): PackedCourse[] =>
  rows.map((c) => ({ ...c, tees: c.tees.map(({ holes, ...t }) => ({ ...t, h: holes.map((x): [number, number, number | null] => [x.number, x.par, x.yards ?? null]) })) }));
export const unpack = (rows: PackedCourse[]): CourseRow[] =>
  rows.map((c) => ({ ...c, tees: c.tees.map(({ h, ...t }) => ({ ...t, holes: h.map(([number, par, yards]) => ({ number, par, yards })) })) }));

/** Every course with playable tees, my favorites and my history at each (Start a round). Works before 0079. */
export async function finderCourses(admin: Admin, playerId: string): Promise<FinderCourseRow[]> {
  const sel79 = 'id, name, lat, lon, city, state, tees(id, name, par, rating, slope, yards, holes(number, par, yards))';
  const selOld = 'id, name, lat, lon, tees(id, name, par, rating, slope, holes(number, par))';
  // Closed courses are hidden (0081); before it, every course. The GolfCore link is there from 0087.
  // The courses, my favourites and my rounds all at once (speed, Dec 2026).
  // The course list is the same for everyone: remembered for a few minutes (a course save clears it: coursesChanged).
  const readList = async (db: Admin) => {
    let res = await db.from('courses').select(`${sel79}, golfcore_url` as string).is('closed_at', null).order('name');
    if (res.error) res = await db.from('courses').select(sel79 as string).is('closed_at', null).order('name');
    if (res.error) res = await db.from('courses').select(sel79 as string).order('name');
    if (res.error) res = await db.from('courses').select(selOld as string).order('name');
    if (res.error) throw new Error(res.error.message); // not remembered
    return pack((res.data ?? []) as unknown as CourseRow[]);
  };
  const [res, favs, rounds] = await Promise.all([
    remember(() => readList(createAdminClient()), 'finder-courses', [COURSES_TAG], () => readList(admin))().then(unpack, () => []),
    admin.from('course_favorites').select('course_id').eq('player_id', playerId),
    trophyRounds(admin, playerId).catch(() => []),
  ]);
  const fav = new Set(favs.error ? [] : ((favs.data ?? []) as { course_id: string }[]).map((f) => f.course_id));
  return res
    .map((c) => {
      const tees = c.tees.filter((t) => t.holes.length).map((t): FinderTee => ({
        id: t.id, name: t.name, par: t.par, rating: Number(t.rating), slope: t.slope, yards: t.yards ?? null,
        holes: [...t.holes].sort((a, b) => a.number - b.number).map((h) => ({ number: h.number, par: h.par, yards: h.yards ?? null })),
      })).sort((a, b) => (b.yards ?? 0) - (a.yards ?? 0) || b.rating - a.rating);
      const mine = rounds.filter((r) => r.course === c.name);
      return {
        id: c.id, name: c.name, city: c.city ?? null, state: c.state ?? null,
        lat: c.lat === null ? null : Number(c.lat), lon: c.lon === null ? null : Number(c.lon),
        favorite: fav.has(c.id), tees, history: mine.length ? courseHistory(mine) : null, golfcoreUrl: c.golfcore_url ?? null,
      };
    })
    .filter((c) => c.tees.length);
}

/**
 * Look up courses we have no GolfCourseAPI match for (not tried in the last 30 days): fill the map centre when there is
 * none, the town, and scorecard yards for tees with the same name and par. Two API calls a course, at most `limit`
 * courses (the free plan allows about 35 calls a day). Stops quietly when the API is not set up or out of calls.
 * Before 0079: does nothing.
 */
export async function locateCourses(admin: Admin, limit: number): Promise<{ checked: number; matched: number }> {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data, error } = await admin.from('courses').select('id, name, lat, lon, tees(id, name, par, holes(id, number))')
    .is('gcapi_id', null).or(`location_checked_at.is.null,location_checked_at.lt.${since}`).order('created_at').limit(limit);
  if (error) return { checked: 0, matched: 0 };
  let checked = 0;
  let matched = 0;
  for (const c of (data ?? []) as { id: string; name: string; lat: number | null; lon: number | null; tees: { id: string; name: string; par: number; holes: { id: string; number: number }[] }[] }[]) {
    try {
      const near = c.lat != null && c.lon != null ? { lat: Number(c.lat), lon: Number(c.lon) } : null;
      const hit = bestMatch(c.name, nearbyResults(await searchCourses(c.name), near, HUNTSVILLE), near);
      checked++;
      if (!hit) {
        await admin.from('courses').update({ location_checked_at: new Date().toISOString() }).eq('id', c.id);
        continue;
      }
      const full = await getCourse(hit.id);
      const taken = await admin.from('courses').select('id').eq('gcapi_id', full.id).neq('id', c.id).maybeSingle();
      const patch: Record<string, unknown> = { city: full.city || null, state: full.state || null, address: full.address || null, location_checked_at: new Date().toISOString() };
      if (!taken.data) patch.gcapi_id = full.id;
      if (!near && full.lat !== null && full.lon !== null) Object.assign(patch, { lat: full.lat, lon: full.lon });
      await admin.from('courses').update(patch).eq('id', c.id);
      for (const t of c.tees) {
        const their = full.tees.find((x) => sameTee(t, x));
        if (!their) continue;
        if (their.yards) await admin.from('tees').update({ yards: their.yards }).eq('id', t.id);
        for (const h of t.holes) {
          const y = their.holes.find((x) => x.number === h.number)?.yards;
          if (y) await admin.from('holes').update({ yards: y }).eq('id', h.id);
        }
      }
      matched++;
    } catch (e) {
      if (e instanceof ActionError && (e.code === ACT.lookupNotConfigured || e.code === ACT.lookupRateLimited)) break;
      console.warn('[course finder] lookup failed for', c.name, e instanceof Error ? e.message : e);
    }
  }
  if (checked) coursesChanged();
  return { checked, matched };
}

/** The app's name for a GolfCourseAPI course: the club, or "Club – Course" when a club has several. */
export const nameOf = (club: string, course: string) => (!course || course === club ? club : club && !course.toLowerCase().includes(club.toLowerCase()) ? `${club} – ${course}` : course);

export type SaveResult = { kind: 'added'; id: string; tees: number } | { kind: 'linked'; id: string } | { kind: 'incomplete' };

/**
 * Put a GolfCourseAPI course in the app for everyone: its tees with rating, slope, par, stroke index and yards, and its
 * location (named asName when given: the library's Spanish and English name). Already here (same GolfCourseAPI id, or the same name added by hand): link it instead of adding it twice.
 * Tees with incomplete scorecards are left out; with none left, nothing is added.
 */
export async function saveLookupCourse(admin: Admin, c: LookupCourse, addedBy: string | null, asName?: string): Promise<SaveResult> {
  const name = asName ?? nameOf(c.clubName, c.courseName);
  const { data: have } = await admin.from('courses').select('id').eq('gcapi_id', c.id).maybeSingle();
  if (have) return { kind: 'linked', id: have.id as string };
  const { data: same } = await admin.from('courses').select('id').is('gcapi_id', null).ilike('name', name).limit(1).maybeSingle();
  if (same) {
    await admin.from('courses').update({ gcapi_id: c.id, city: c.city || null, state: c.state || null, address: c.address || null }).eq('id', same.id);
    coursesChanged();
    return { kind: 'linked', id: same.id as string };
  }
  const tees = c.tees.filter((t) => !t.issues.length);
  if (!tees.length) return { kind: 'incomplete' };
  const { data: row, error } = await admin.from('courses').insert({
    name, gcapi_id: c.id, city: c.city || null, state: c.state || null, address: c.address || null,
    lat: c.lat, lon: c.lon, location_checked_at: new Date().toISOString(), added_by: addedBy,
  }).select('id').single();
  if (error) throw new Error(error.message);
  for (const t of tees) {
    const { data: tr, error: te } = await admin.from('tees').insert({ course_id: row.id, name: t.name, rating: t.rating, slope: t.slope, par: t.par, yards: t.yards && t.yards >= 500 ? t.yards : null }).select('id').single();
    if (te) throw new Error(te.message);
    const { error: he } = await admin.from('holes').insert(t.holes.map((h) => ({ tee_id: tr.id, number: h.number, par: h.par, stroke_index: h.strokeIndex, yards: h.yards && h.yards >= 30 && h.yards <= 800 ? h.yards : null })));
    if (he) throw new Error(he.message);
  }
  coursesChanged();
  return { kind: 'added', id: row.id as string, tees: tees.length };
}

import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getCourse, searchCourses } from '@/lib/golfCourseApi';
import { bestMatch, courseHistory, sameTee, type CourseHistory, type FinderTee } from '@/lib/courseFinder';
import { trophyRounds } from '@/lib/trophiesServer';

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
};

type TeeRow = { id: string; name: string; par: number; rating: number | string; slope: number; yards?: number | null; holes: { number: number; par: number; yards?: number | null }[] };
type CourseRow = { id: string; name: string; lat: number | null; lon: number | null; city?: string | null; state?: string | null; tees: TeeRow[] };

/** Every course with playable tees, my favorites and my history at each (Start a round). Works before 0079. */
export async function finderCourses(admin: Admin, playerId: string): Promise<FinderCourseRow[]> {
  const sel79 = 'id, name, lat, lon, city, state, tees(id, name, par, rating, slope, yards, holes(number, par, yards))';
  const selOld = 'id, name, lat, lon, tees(id, name, par, rating, slope, holes(number, par))';
  let res = await admin.from('courses').select(sel79 as string).order('name');
  if (res.error) res = await admin.from('courses').select(selOld as string).order('name');
  const [favs, rounds] = await Promise.all([
    admin.from('course_favorites').select('course_id').eq('player_id', playerId),
    trophyRounds(admin, playerId).catch(() => []),
  ]);
  const fav = new Set(favs.error ? [] : ((favs.data ?? []) as { course_id: string }[]).map((f) => f.course_id));
  return ((res.data ?? []) as unknown as CourseRow[])
    .map((c) => {
      const tees = c.tees.filter((t) => t.holes.length).map((t): FinderTee => ({
        id: t.id, name: t.name, par: t.par, rating: Number(t.rating), slope: t.slope, yards: t.yards ?? null,
        holes: [...t.holes].sort((a, b) => a.number - b.number).map((h) => ({ number: h.number, par: h.par, yards: h.yards ?? null })),
      })).sort((a, b) => (b.yards ?? 0) - (a.yards ?? 0) || b.rating - a.rating);
      const mine = rounds.filter((r) => r.course === c.name);
      return {
        id: c.id, name: c.name, city: c.city ?? null, state: c.state ?? null,
        lat: c.lat === null ? null : Number(c.lat), lon: c.lon === null ? null : Number(c.lon),
        favorite: fav.has(c.id), tees, history: mine.length ? courseHistory(mine) : null,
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
      const hit = bestMatch(c.name, await searchCourses(c.name), near);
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
  return { checked, matched };
}

'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getCourse, searchCourses } from '@/lib/golfCourseApi';
import { courseHistory } from '@/lib/courseFinder';
import { locateCourses } from '@/lib/courseFinderServer';
import { trophyRounds } from '@/lib/trophiesServer';
import { formatShortDate } from '@/lib/time';

const id = z.string().uuid();
/** Each player's daily share of the GolfCourseAPI free plan (about 35 calls a day for the whole app). */
const SEARCHES_A_DAY = 8;
const ADDS_A_DAY = 3;

async function usedToday(entity: string, playerId: string): Promise<number> {
  const { count } = await createAdminClient().from('audit_log').select('id', { count: 'exact', head: true })
    .eq('entity', entity).eq('actor_player_id', playerId).gte('created_at', new Date(Date.now() - 864e5).toISOString());
  return count ?? 0;
}

/** Star or unstar a course: starred courses sit at the top of Start a round. */
export async function setFavorite(courseId: string, on: boolean): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const c = id.parse(courseId);
    const admin = createAdminClient();
    const { error } = on
      ? await admin.from('course_favorites').upsert({ player_id: player.id, course_id: c })
      : await admin.from('course_favorites').delete().eq('player_id', player.id).eq('course_id', c);
    if (error) throw new ActionError(ACT.lookupUnavailable, 'Favorites need migration 0079 first');
    return null;
  });
}

export type CourseExtras = { notes: { hole: number; body: string }[]; friends: { name: string; gross: number; date: string }[] };

/** For the chosen course: my hole notes, and the best 18 of each player I follow there. */
export async function courseExtras(courseId: string): Promise<ActionResult<CourseExtras>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const c = id.parse(courseId);
    const admin = createAdminClient();
    const [{ data: course }, notes, { data: follows }] = await Promise.all([
      admin.from('courses').select('name').eq('id', c).maybeSingle(),
      admin.from('hole_notes').select('hole, body').eq('player_id', player.id).eq('course_id', c).order('hole'),
      admin.from('follows').select('followee_id').eq('follower_id', player.id).limit(30),
    ]);
    if (!course) throw new ActionError(ACT.notFound, 'Course not found');
    const ids = ((follows ?? []) as { followee_id: string }[]).map((f) => f.followee_id);
    const { data: ppl } = ids.length ? await admin.from('players').select('id, name').in('id', ids) : { data: [] };
    const friends: CourseExtras['friends'] = [];
    for (const p of (ppl ?? []) as { id: string; name: string }[]) {
      const h = courseHistory((await trophyRounds(admin, p.id)).filter((r) => r.course === course.name));
      if (h.best18) friends.push({ name: p.name, gross: h.best18.gross, date: formatShortDate(h.best18.date) });
    }
    return {
      notes: notes.error ? [] : ((notes.data ?? []) as { hole: number; body: string }[]),
      friends: friends.sort((a, b) => a.gross - b.gross || a.name.localeCompare(b.name)),
    };
  });
}

export type FoundCourse = { gcapiId: string; name: string; place: string; inApp: string | null };

const nameOf = (club: string, course: string) => (!course || course === club ? club : club && !course.toLowerCase().includes(club.toLowerCase()) ? `${club} – ${course}` : course);

/** Search every course in the US (GolfCourseAPI) by name: a few searches a day each. */
export async function searchAllCourses(query: string): Promise<ActionResult<FoundCourse[]>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const q = z.string().trim().min(3, 'Type at least 3 letters to search.').max(100).parse(query);
    if ((await usedToday('course_search', player.id)) >= SEARCHES_A_DAY) throw new ActionError(ACT.lookupRateLimited, 'That’s enough course searches for today. Try again tomorrow.');
    const admin = createAdminClient();
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_search', entity_id: null, before: null, after: { q } });
    const found = await searchCourses(q);
    const { data: have } = found.length ? await admin.from('courses').select('id, gcapi_id').in('gcapi_id', found.map((f) => f.id)) : { data: [] };
    const inApp = new Map(((have ?? []) as { id: string; gcapi_id: string }[]).map((h) => [h.gcapi_id, h.id]));
    const { data: named } = await admin.from('courses').select('id, name').is('gcapi_id', null);
    const byName = new Map(((named ?? []) as { id: string; name: string }[]).map((c) => [c.name.trim().toLowerCase(), c.id]));
    return found.slice(0, 15).map((f) => {
      const name = nameOf(f.clubName, f.courseName);
      return { gcapiId: f.id, name, place: [f.city, f.state].filter(Boolean).join(', '), inApp: inApp.get(f.id) ?? byName.get(name.toLowerCase()) ?? null };
    });
  });
}

/**
 * Add a course from GolfCourseAPI so anyone can play it: its tees with rating, slope, par, stroke index and yards, and
 * its location. Tees with incomplete scorecards are left out. Returns the course id (an existing one if already added).
 */
export async function addCourseFromLookup(gcapiId: string): Promise<ActionResult<{ id: string; tees: number }>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const gid = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Pick a course from the search results.').parse(gcapiId);
    const admin = createAdminClient();
    const { data: have, error: e79 } = await admin.from('courses').select('id').eq('gcapi_id', gid).maybeSingle();
    if (e79) throw new ActionError(ACT.lookupUnavailable, 'Adding courses needs migration 0079 first');
    if (have) return { id: have.id as string, tees: 0 };
    if ((await usedToday('course_add', player.id)) >= ADDS_A_DAY) throw new ActionError(ACT.lookupRateLimited, 'You’ve added 3 courses today. Try again tomorrow.');
    const c = await getCourse(gid);
    // Already here under the same name (added by hand): link it instead of adding it twice.
    const { data: same } = await admin.from('courses').select('id').is('gcapi_id', null).ilike('name', nameOf(c.clubName, c.courseName)).limit(1).maybeSingle();
    if (same) {
      await admin.from('courses').update({ gcapi_id: c.id, city: c.city || null, state: c.state || null, address: c.address || null }).eq('id', same.id);
      return { id: same.id as string, tees: 0 };
    }
    const tees = c.tees.filter((t) => !t.issues.length);
    if (!tees.length) throw new ActionError(ACT.invalid, 'That course’s scorecard isn’t complete in the course database. Ask a commissioner to add it.');
    const { data: row, error } = await admin.from('courses').insert({
      name: nameOf(c.clubName, c.courseName), gcapi_id: c.id, city: c.city || null, state: c.state || null, address: c.address || null,
      lat: c.lat, lon: c.lon, location_checked_at: new Date().toISOString(), added_by: player.id,
    }).select('id').single();
    if (error) throw new Error(error.message);
    for (const t of tees) {
      const { data: tr, error: te } = await admin.from('tees').insert({ course_id: row.id, name: t.name, rating: t.rating, slope: t.slope, par: t.par, yards: t.yards && t.yards >= 500 ? t.yards : null }).select('id').single();
      if (te) throw new Error(te.message);
      const { error: he } = await admin.from('holes').insert(t.holes.map((h) => ({ tee_id: tr.id, number: h.number, par: h.par, stroke_index: h.strokeIndex, yards: h.yards && h.yards >= 30 && h.yards <= 800 ? h.yards : null })));
      if (he) throw new Error(he.message);
    }
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'course_add', entity_id: row.id, before: null, after: { gcapi_id: c.id, name: nameOf(c.clubName, c.courseName), tees: tees.length } });
    revalidatePath('/rounds/new');
    return { id: row.id as string, tees: tees.length };
  });
}

/** Commissioner: look up locations, towns and yards for courses that have none yet (up to 8 courses, 16 API calls). */
export async function locateCoursesNow(): Promise<ActionResult<{ checked: number; matched: number }>> {
  await requireCommissioner();
  return toResult(async () => {
    const r = await locateCourses(createAdminClient(), 8);
    revalidatePath('/admin/courses');
    return r;
  });
}

import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getCourse, searchCourses } from '@/lib/golfCourseApi';
import { bestMatch, milesBetween, nameMatch } from '@/lib/courseFinder';
import { saveLookupCourse } from '@/lib/courseFinderServer';
import { LIBRARY_CALLS_A_DAY, LIBRARY_COURSES_A_RUN, REVIEW_DAYS_AHEAD, bothNames, dropped, partsToStart, osmQuery, parseOsm, partEntries, partFor, partStartsOn, partsByWeek, sameCourse, searchName, type OsmCourse, type StateLibrary } from '@/lib/courseLibrary';
import { LIBRARY } from '@/data/courseLibrary';
import { coursesChanged } from '@/lib/remember';

type Admin = SupabaseClient;
const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** Every golf course OpenStreetMap has in a state. OSM_FAKE=1 (e2e): a saved answer in test/fixtures. */
export async function fetchOsm(area: string): Promise<OsmCourse[]> {
  // The saved answer is Alabama's; other areas get none (Panama started early on 2026-12-13 and must not reuse it).
  if (process.env.OSM_FAKE === '1') return area === 'US-AL' ? parseOsm(JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'osm-golf.json'), 'utf8'))) : [];
  const res = await fetch(OVERPASS, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'GolfFormatClub course library' },
    body: `data=${encodeURIComponent(osmQuery(area))}`,
    signal: AbortSignal.timeout(100_000),
  });
  if (!res.ok) throw new Error(`OpenStreetMap answered ${res.status}`);
  return parseOsm(await res.json());
}

/**
 * Start the parts whose week has come: their courses from both lists go in the queue. When OpenStreetMap can't be
 * reached, a part waits two days for it, then starts from the hand-made list alone.
 */
/**
 * Started parts follow later list changes (Stephen, 2026-12-13): names on the part's drop list leave the library (a course
 * the library itself added is marked closed), and a
 * course added to the list (a new name) is queued. Costs no lookups; the queued ones are checked like any other.
 */
async function fixStartedParts(admin: Admin, libs: StateLibrary[], rows: { state: string; part: number; name: string; status: string; course_id: string | null }[]) {
  for (const lib of libs) for (const p of lib.parts) {
    const mine = rows.filter((r) => r.state === p.state && r.part === p.part);
    if (!mine.length) continue;
    const goneRows = mine.filter((r) => dropped(p, r.name));
    const gone = goneRows.map((r) => r.name);
    // One the library added itself (a range, a closed course, a duplicate) is marked closed: off Start a round, rounds kept, can be reopened.
    const madeHere = goneRows.filter((r) => r.status === 'added' && r.course_id).map((r) => r.course_id!);
    if (madeHere.length) await admin.from('courses').update({ closed_at: new Date().toISOString() }).in('id', madeHere).is('closed_at', null);
    if (gone.length) {
      const { error } = await admin.from('course_library').delete().eq('state', p.state).eq('part', p.part).in('name', gone);
      if (error) console.warn('[course library] could not drop', error.message);
    }
    const have = new Set(mine.map((r) => r.name.toLowerCase()));
    const fresh = p.list.filter((l) => !dropped(p, l.name) && !have.has(l.name.toLowerCase()));
    if (fresh.length) {
      const held = mine.some((r) => r.status === 'held');
      const { error } = await admin.from('course_library').upsert(fresh.map((l) => ({
        state: p.state, part: p.part, name: l.name, city: l.city, lat: null, lon: null, source: 'list', access: l.access ?? 'unknown', list_closed: !!l.closed,
        ...(held ? { status: 'held' } : {}),
      })), { onConflict: 'state,part,name', ignoreDuplicates: true });
      if (error) console.warn('[course library] could not queue new names', error.message);
    }
  }
}

async function seedDueParts(admin: Admin, libs: StateLibrary[], today: string): Promise<number> {
  const { data: rows, error } = await admin.from('course_library').select('state, part, status, name, course_id');
  if (error) return 0;
  const list = (rows ?? []) as { state: string; part: number; status: string; name: string; course_id: string | null }[];
  const seeded = new Set(list.map((r) => `${r.state}:${r.part}`));
  await fixStartedParts(admin, libs, list);
  // A part waiting for the commissioner's OK counts as busy, so parts don't keep starting early behind it.
  const todo = partsToStart(libs, today, seeded, !list.some((r) => r.status === 'queued' || r.status === 'held'), REVIEW_DAYS_AHEAD);
  let added = 0;
  for (const lib of libs) {
    const mine = todo.filter((x) => x.lib === lib);
    if (!mine.length) continue;
    let osm: OsmCourse[] | null = null;
    try { osm = await fetchOsm(lib.osmArea); } catch (e) { console.warn('[course library] OpenStreetMap failed', e instanceof Error ? e.message : e); }
    for (const { part: p, early } of mine) {
      // Without OpenStreetMap a due part waits two days, then goes on with the hand-made list; an early part just waits.
      const waited = !early && Date.parse(`${today}T12:00:00Z`) - Date.parse(`${partStartsOn(lib, p.part)}T12:00:00Z`) >= 2 * 864e5;
      if (!osm && !waited) continue;
      const entries = partEntries(p, lib.parts, osm ?? []);
      // Held until the commissioner taps Start. Before migration 0095 the database refuses "held": the part waits for it.
      const { error: ie } = await admin.from('course_library').upsert(entries.map((e) => ({
        state: e.state, part: e.part, name: e.name, city: e.city, lat: e.lat, lon: e.lon, source: e.source, access: e.access,
        list_closed: e.listClosed, status: 'held', note: osm ? null : 'OpenStreetMap could not be reached; hand-made list only',
      })), { onConflict: 'state,part,name', ignoreDuplicates: true });
      if (ie?.code === '23514') { console.warn('[course library] new parts wait for migration 0095'); return added; }
      if (ie) throw new Error(ie.message);
      added += entries.length;
    }
  }
  return added;
}

/** GolfCourseAPI calls the library made in the last 24 hours. */
async function callsToday(admin: Admin): Promise<number> {
  const { data } = await admin.from('course_library').select('calls').gte('checked_at', new Date(Date.now() - 864e5).toISOString()).gt('calls', 0);
  return ((data ?? []) as { calls: number }[]).reduce((a, r) => a + r.calls, 0);
}

type Row = { id: string; state: string; part: number; name: string; city: string | null; lat: number | null; lon: number | null; source: string; list_closed: boolean };

/** One queued course: closed, not found, already here, added, or its scorecard isn't complete. */
async function checkOne(admin: Admin, r: Row): Promise<{ status: string; calls: number; course_id?: string | null; gcapi_id?: string | null; note?: string | null }> {
  if (r.list_closed) {
    // Closed per the news: never added. One already in the app is hidden only when the map doesn't show it either.
    const { data: here } = await admin.from('courses').select('id, name, closed_at').ilike('name', r.name).limit(1).maybeSingle();
    if (here && r.source === 'list' && !here.closed_at) await admin.from('courses').update({ closed_at: new Date().toISOString() }).eq('id', here.id);
    return { status: 'closed', calls: 0, course_id: here?.id ?? null, note: here && r.source !== 'list' ? 'Reported closed, but still on the map: left open' : null };
  }
  const lib = LIBRARY.find((l) => l.state === r.state);
  // Search by the club (before " – "): the course database lists each of a club's courses under it.
  const found = (await searchCourses(searchName(r.name))).filter((f) => lib?.country
    ? f.country.toLowerCase() === lib.country.toLowerCase()
    : f.state.toUpperCase() === r.state || f.state.toLowerCase() === lib?.name.toLowerCase());
  const near = r.lat != null && r.lon != null ? { lat: Number(r.lat), lon: Number(r.lon) } : null;
  const hit = bestMatch(r.name, found, near) ?? (found.length === 1 && sameCourse(r.name, `${found[0]!.clubName} ${found[0]!.courseName}`) ? found[0]! : null);
  if (!hit) return { status: 'no_match', calls: 1 };
  const { data: have } = await admin.from('courses').select('id').eq('gcapi_id', hit.id).maybeSingle();
  if (have) return { status: 'linked', calls: 1, course_id: have.id as string, gcapi_id: hit.id };
  // Here already under another name (added by hand, before lookups): link it rather than add it twice.
  const { data: mine } = await admin.from('courses').select('id, name, lat, lon').is('gcapi_id', null);
  const hand = ((mine ?? []) as { id: string; name: string; lat: number | null; lon: number | null }[]).find((c) => sameCourse(c.name, `${hit.clubName} ${hit.courseName}`)
    && (c.lat == null || hit.lat == null || milesBetween({ lat: Number(c.lat), lon: Number(c.lon) }, { lat: hit.lat, lon: hit.lon! }) < 3));
  if (hand) {
    await admin.from('courses').update({ gcapi_id: hit.id, city: hit.city || null, state: hit.state || null, address: hit.address || null }).eq('id', hand.id);
    return { status: 'linked', calls: 1, course_id: hand.id, gcapi_id: hit.id };
  }
  const saved = await saveLookupCourse(admin, await getCourse(hit.id), null, bothNames(r.name) ? r.name : undefined);
  if (saved.kind === 'incomplete') return { status: 'incomplete', calls: 2, gcapi_id: hit.id, note: 'No tee with a full 18-hole scorecard (rating, slope, par and stroke index)' };
  return { status: saved.kind, calls: 2, course_id: saved.id, gcapi_id: hit.id };
}

export type LibraryRun = { seeded: number; checked: number; added: number; stopped: string | null };

/**
 * The library's turn (each scheduler run, and the commissioner's "Run now"): start the parts whose week has come,
 * then look up a few queued courses, keeping to the library's daily share of the GolfCourseAPI free plan.
 * Before 0081: does nothing.
 */
export async function runCourseLibrary(admin: Admin, today: string, maxCourses = LIBRARY_COURSES_A_RUN, libs: StateLibrary[] = LIBRARY): Promise<LibraryRun> {
  const out: LibraryRun = { seeded: 0, checked: 0, added: 0, stopped: null };
  const probe = await admin.from('course_library').select('id', { head: true, count: 'exact' });
  if (probe.error) return { ...out, stopped: 'The course library needs migration 0081 first' };
  out.seeded = await seedDueParts(admin, libs, today);
  const left = Math.floor((LIBRARY_CALLS_A_DAY - (await callsToday(admin))) / 2);
  if (left <= 0) return { ...out, stopped: 'Today’s share of course lookups is used up; more tomorrow' };
  // The part whose week came first goes first (Stephen moved parts around, 2026-12-08), then by source and name.
  const week = new Map(partsByWeek(libs).map((x, i) => [`${x.lib.state}:${x.part.part}`, i]));
  const { data } = await admin.from('course_library').select('id, state, part, name, city, lat, lon, source, list_closed')
    .eq('status', 'queued').order('source').order('name').limit(1000);
  const queue = ((data ?? []) as Row[]).sort((a, b) => (week.get(`${a.state}:${a.part}`) ?? 999) - (week.get(`${b.state}:${b.part}`) ?? 999));
  for (const r of queue.slice(0, Math.min(maxCourses, left))) {
    try {
      const res = await checkOne(admin, r);
      await admin.from('course_library').update({ ...res, checked_at: new Date().toISOString() }).eq('id', r.id);
      out.checked++;
      if (res.status === 'added') out.added++;
    } catch (e) {
      if (e instanceof ActionError && (e.code === ACT.lookupNotConfigured || e.code === ACT.lookupRateLimited)) {
        out.stopped = e.message;
        break;
      }
      await admin.from('course_library').update({ status: 'error', calls: 1, checked_at: new Date().toISOString(), note: e instanceof Error ? e.message.slice(0, 200) : 'Lookup failed' }).eq('id', r.id);
      out.checked++;
    }
  }
  coursesChanged();
  return out;
}

export type LibraryPartView = { state: string; stateName: string; part: number; name: string; startsOn: string; started: boolean; counts: Record<string, number>; total: number };
export type LibraryRowView = { id: string; name: string; city: string | null; source: string; access: string; status: string; note: string | null; course_id: string | null };
/** Names this alike are offered first as the same course; less alike (Gunter's Landing v Sunset Landing) must be picked by hand. */
export const LIKELY_SAME = 1.5;

/** A course in the app neither list found; options: that part's looked-up library names, the likeliest first. */
export type UnconfirmedCourse = { id: string; name: string; city: string | null; state: string; part: number; options: { id: string; name: string; likely: boolean }[] };

/** The admin page: each part with its counts, and the rows of one part. */
export async function libraryOverview(admin: Admin): Promise<{ ready: boolean; parts: LibraryPartView[]; rows: (LibraryRowView & { state: string; part: number })[]; closed: { id: string; name: string }[]; unconfirmed: UnconfirmedCourse[] }> {
  const res = await admin.from('course_library').select('id, state, part, name, city, source, access, status, note, course_id').order('name');
  if (res.error) return { ready: false, parts: [], rows: [], closed: [], unconfirmed: [] };
  const rows = (res.data ?? []) as (LibraryRowView & { state: string; part: number })[];
  const parts = LIBRARY.flatMap((lib) => lib.parts.map((p): LibraryPartView => {
    const mine = rows.filter((r) => r.state === p.state && r.part === p.part);
    const counts: Record<string, number> = {};
    for (const r of mine) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return { state: lib.state, stateName: lib.name, part: p.part, name: p.name, startsOn: partStartsOn(lib, p.part), started: mine.length > 0, counts, total: mine.length };
  }));
  const { data: all } = await admin.from('courses').select('id, name, city, state, lat, lon, closed_at').order('name');
  const courses = (all ?? []) as { id: string; name: string; city: string | null; state: string | null; lat: number | null; lon: number | null; closed_at: string | null }[];
  // Still there? A course in a finished part that neither list found: the commissioner decides.
  const found = new Set(rows.map((r) => r.course_id).filter(Boolean));
  const unconfirmed: UnconfirmedCourse[] = [];
  for (const c of courses) {
    if (c.closed_at || found.has(c.id) || c.lat == null || c.lon == null) continue;
    const at = { lat: Number(c.lat), lon: Number(c.lon) };
    for (const lib of LIBRARY) {
      const p = partFor(lib.parts, at);
      const names = [lib.state, lib.name, lib.country].filter(Boolean).map((n) => n!.toUpperCase());
      const inState = c.state ? names.includes(c.state.toUpperCase()) : Math.min(...p.centers.map((x) => milesBetween(x, at))) < 40;
      if (!inState) continue;
      const view = parts.find((v) => v.state === lib.state && v.part === p.part)!;
      if (view.started && !view.counts.queued && !view.counts.held) {
        const mine = rows.filter((r) => r.state === lib.state && r.part === p.part && r.status !== 'removed' && r.status !== 'closed');
        const score = (n: string) => nameMatch(c.name, n, '') + nameMatch(n, c.name, '') + (n.replace(/\s+/g, '').toLowerCase() === c.name.replace(/\s+/g, '').toLowerCase() ? 2 : 0);
        const options = mine.map((r) => ({ id: r.id, name: r.name, s: score(r.name) })).sort((a, b) => b.s - a.s || a.name.localeCompare(b.name)).map(({ id, name, s }) => ({ id, name, likely: s >= LIKELY_SAME }));
        unconfirmed.push({ id: c.id, name: c.name, city: c.city, state: lib.state, part: p.part, options });
      }
      break;
    }
  }
  return { ready: true, parts, rows, closed: courses.filter((c) => c.closed_at).map((c) => ({ id: c.id, name: c.name })), unconfirmed };
}

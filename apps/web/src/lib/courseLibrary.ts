import { milesBetween, nameMatch } from '@/lib/courseFinder';

/**
 * Course library (Stephen, 2026-12-07): every course, state by state, one part of a state a week. Pure helpers: the
 * parts and their weeks, reading OpenStreetMap golf courses, and checking the two lists against each other.
 */

export type Access = 'public' | 'private' | 'military' | 'resort' | 'unknown';
/** One course on the hand-made list (from public course directories). Spanish names carry the English one: "Club de Golf de Panamá (Panama Golf Club)". */
export type ListCourse = { name: string; city: string; access?: Access; closed?: boolean };

/** What to search the course database for: the club (before " – "), without the English name in brackets or accents. */
export const searchName = (name: string) => name.replace(/\s*\([^)]*\)\s*/g, ' ').split(/\s[–—-]\s/)[0]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
/** A name that carries both languages keeps them in the app. */
export const bothNames = (name: string) => /\([^)]+\)/.test(name);
export type Place = { lat: number; lon: number };
/** startsOn: this part's own week, when the state's parts aren't back to back (Stephen moved some, 2026-12-08). */
/** drop: names kept out of the library, from either list (closed, renamed or a duplicate; Stephen, 2026-12-13). Exact names, case ignored. */
export type Part = { state: string; part: number; name: string; centers: Place[]; list: ListCourse[]; startsOn?: string; drop?: string[] };

/** Whether a part keeps this name out of the library. */
export const dropped = (part: Part, name: string) => (part.drop ?? []).some((d) => d.toLowerCase() === name.trim().toLowerCase());
/** A US state, or a country (country set: the course database lists it by country, with provinces as states). */
export type StateLibrary = { state: string; name: string; country?: string; osmArea: string; startsOn: string; parts: Part[] };
export type OsmCourse = { osmId: string; name: string; lat: number; lon: number; access: Access };
export type LibraryEntry = { state: string; part: number; name: string; city: string | null; lat: number | null; lon: number | null; source: 'osm' | 'list' | 'both'; access: Access; listClosed: boolean };

/**
 * The library's daily share of GolfCourseAPI calls (2 a course, so about 15 courses a day). Keep it modest even on a
 * paid plan: their terms (section 3) forbid automated loops that compile a substantial share of their courses
 * (Stephen, 2026-12-13). The library covers only the listed parts (Alabama, Georgia, Panama, and any state Stephen adds
 * for a trip); any other course comes in only when a player searches for it.
 */
export const LIBRARY_CALLS_A_DAY = 30;
/** Courses looked up each time the scheduler runs (every 15 minutes), so a day's share is spread out. */
export const LIBRARY_COURSES_A_RUN = 2;

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** The week a part starts: its own date if it has one, else the state's first part on its start date, then one part a week. */
export const partStartsOn = (lib: StateLibrary, part: number) => lib.parts.find((p) => p.part === part)?.startsOn ?? addDays(lib.startsOn, (part - 1) * 7);

/** Every part in the order its week comes (ties: the library's order). */
export const partsByWeek = (libs: StateLibrary[]) =>
  libs.flatMap((l) => l.parts.map((p) => ({ lib: l, part: p, startsOn: partStartsOn(l, p.part) }))).sort((a, b) => a.startsOn.localeCompare(b.startsOn));

/** Parts whose week has come (today is a YYYY-MM-DD date in Central time). */
export function dueParts(libs: StateLibrary[], today: string): Part[] {
  return libs.flatMap((l) => l.parts.filter((p) => partStartsOn(l, p.part) <= today));
}

/**
 * The parts to start now: every part whose date has come and isn't started, and, when nothing is waiting to be looked
 * up and no part is due, the next part in date order, early (Stephen, 2026-12-13: "if an area gets done faster then we
 * start the next region quicker"). One early part at a time, so the daily share of lookups still sets the pace.
 * aheadDays: parts this close to their date fill their list early too, to wait for the commissioner's OK.
 */
export function partsToStart(libs: StateLibrary[], today: string, started: Set<string>, queueEmpty: boolean, aheadDays = 0): { lib: StateLibrary; part: Part; early: boolean }[] {
  const waiting = partsByWeek(libs).filter((x) => !started.has(`${x.lib.state}:${x.part.part}`));
  const soon = addDays(today, aheadDays);
  const due = waiting.filter((x) => x.startsOn <= soon).map((x) => ({ lib: x.lib, part: x.part, early: x.startsOn > today }));
  if (due.length || !queueEmpty || !waiting.length) return due;
  return [{ lib: waiting[0]!.lib, part: waiting[0]!.part, early: true }];
}

/** The Overpass query for every golf course in a state (ways and relations, with their centre). */
export const osmQuery = (area: string) =>
  `[out:json][timeout:90];${area.includes('-') ? `area["ISO3166-2"="${area}"][admin_level=4]` : `area["ISO3166-1"="${area}"][admin_level=2]`}->.a;(way["leisure"="golf_course"](area.a);relation["leisure"="golf_course"](area.a););out center tags;`;

/** Not a course to play 18 or 9 on. */
const NOT_A_COURSE = /\b(driving range|range|disc|frisbee|foot ?golf|putt|mini|miniature|practice|top ?golf|par 3 range)\b/i;

/** Named golf courses from an Overpass answer. Unnamed ones and ranges are left out. */
export function parseOsm(json: unknown): OsmCourse[] {
  const els = (json as { elements?: unknown[] } | null)?.elements ?? [];
  const out: OsmCourse[] = [];
  for (const raw of els) {
    const e = raw as { type?: string; id?: number; tags?: Record<string, string>; center?: { lat: number; lon: number }; lat?: number; lon?: number };
    const name = e.tags?.name?.trim();
    const lat = e.center?.lat ?? e.lat;
    const lon = e.center?.lon ?? e.lon;
    if (!name || lat == null || lon == null || NOT_A_COURSE.test(name)) continue;
    const a = (e.tags?.access ?? '').toLowerCase();
    const military = e.tags?.military || /\b(arsenal|air force|afb|army|navy|fort)\b/i.test(name);
    out.push({ osmId: `${e.type}/${e.id}`, name, lat, lon, access: military ? 'military' : a === 'private' || a === 'members' ? 'private' : a === 'yes' || a === 'public' ? 'public' : 'unknown' });
  }
  return out;
}

/** The part a place belongs to: the one with the nearest centre. */
export function partFor(parts: Part[], at: Place): Part {
  let best = parts[0]!;
  let d = Infinity;
  for (const p of parts) for (const c of p.centers) {
    const m = milesBetween(at, c);
    if (m < d) { d = m; best = p; }
  }
  return best;
}

/** Two names for the same course: most words shared, both ways. */
export const sameCourse = (a: string, b: string) => nameMatch(a, b, '') >= 0.6 && nameMatch(b, a, '') >= 0.6;

/**
 * One part's courses: the hand-made list checked against OpenStreetMap. A course on both is "both" and takes the map's
 * location; one on only one list is still looked up (GolfCourseAPI decides whether it is a real course). Several map
 * shapes of the same course (two nines drawn apart) count once.
 */
export function partEntries(part: Part, allParts: Part[], osm: OsmCourse[]): LibraryEntry[] {
  const mine = osm.filter((o) => partFor(allParts, o).part === part.part);
  const used = new Set<string>();
  const out: LibraryEntry[] = [];
  for (const l of part.list) {
    if (dropped(part, l.name)) continue;
    const hit = mine.find((o) => !used.has(o.osmId) && sameCourse(l.name, o.name));
    if (hit) for (const o of mine) if (sameCourse(o.name, hit.name) && milesBetween(o, hit) < 3) used.add(o.osmId);
    out.push({
      state: part.state, part: part.part, name: l.name, city: l.city, lat: hit?.lat ?? null, lon: hit?.lon ?? null,
      source: hit ? 'both' : 'list', access: l.access ?? hit?.access ?? 'unknown', listClosed: !!l.closed,
    });
  }
  for (const o of mine) {
    if (used.has(o.osmId)) continue;
    for (const p of mine) if (sameCourse(p.name, o.name) && milesBetween(p, o) < 3) used.add(p.osmId);
    if (dropped(part, o.name) || out.some((e) => e.name.toLowerCase() === o.name.toLowerCase())) continue;
    out.push({ state: part.state, part: part.part, name: o.name, city: null, lat: o.lat, lon: o.lon, source: 'osm', access: o.access, listClosed: false });
  }
  return out;
}

/**
 * Stephen checks each part's list before any lookups (2026-12-13; a week ahead from 2026-12-14): a part fills its list this many days before its date
 * and waits ("held") until he taps Start; he can remove closed courses, ranges and duplicates first.
 */
export const REVIEW_DAYS_AHEAD = 7;

export type LibraryStatus = 'held' | 'removed' | 'queued' | 'added' | 'linked' | 'no_match' | 'incomplete' | 'closed' | 'error';
export const STATUS_TEXT: Record<LibraryStatus, string> = {
  held: 'Waiting for your OK',
  removed: 'Removed',
  queued: 'Waiting',
  added: 'Added',
  linked: 'Already here',
  no_match: 'Not in the course database',
  incomplete: 'Scorecard not complete',
  closed: 'Closed',
  error: 'Lookup failed',
};

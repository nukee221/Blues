/** Course finder (Batch 7 step 8). Pure (tested): no network, no React. */
import { yardsBetween, type LatLon } from '@/lib/geo';
import type { TrophyRound } from '@/lib/trophies';

export type FinderHole = { number: number; par: number; yards: number | null };
export type FinderTee = { id: string; name: string; par: number; rating: number; slope: number; yards: number | null; holes: FinderHole[] };
export type Nine = { par: number; yards: number | null; holes: number };

/** Straight-line miles, one decimal. */
export const milesBetween = (a: LatLon, b: LatLon) => Math.round((yardsBetween(a, b) / 1760) * 10) / 10;

/** Par and yards for a run of holes; yards only when every hole has them. */
function sum(holes: FinderHole[]): Nine {
  const known = holes.every((h) => h.yards !== null);
  return { par: holes.reduce((s, h) => s + h.par, 0), yards: known && holes.length ? holes.reduce((s, h) => s + (h.yards ?? 0), 0) : null, holes: holes.length };
}

/** 18 holes, front nine and back nine (the nines only for an 18-hole tee). The tee's own total wins for 18. */
export function nines(tee: FinderTee): { all: Nine; front: Nine | null; back: Nine | null } {
  const hs = [...tee.holes].sort((a, b) => a.number - b.number);
  const all = sum(hs);
  if (all.yards === null && tee.yards !== null && hs.length === 18) all.yards = tee.yards;
  if (hs.length < 18) return { all, front: null, back: null };
  return { all, front: sum(hs.filter((h) => h.number <= 9)), back: sum(hs.filter((h) => h.number >= 10)) };
}

/**
 * The course length that suits a handicap: about 6,900 yards at scratch, 55 yards shorter for each stroke (6,350 at a
 * 10, 5,800 at a 20, 5,250 at a 30), kept between 4,800 and 7,200. A rule of thumb in the spirit of "play it forward".
 */
export const targetYards = (index: number) => Math.round(Math.min(7200, Math.max(4800, 6900 - 55 * index)) / 10) * 10;
/** Without yardage, the course rating that suits a handicap (72.5 at scratch, 0.14 lower per stroke). */
const targetRating = (index: number) => 72.5 - 0.14 * index;

const womens = (name: string) => /\(w\)|women|ladies/i.test(name);

/**
 * The tee to recommend for a handicap index: the one whose 18-hole length is nearest the target (by course rating
 * when no tee has yardage). Women's tees are only picked when the course has nothing else. Null without a handicap.
 */
export function recommendTee(tees: FinderTee[], index: number | null): { teeId: string; target: number | null; why: string } | null {
  if (index === null || !tees.length) return null;
  const pool = tees.some((t) => !womens(t.name)) ? tees.filter((t) => !womens(t.name)) : tees;
  const withYards = pool.map((t) => ({ t, y: nines(t).all.yards })).filter((x): x is { t: FinderTee; y: number } => x.y !== null && x.t.holes.length >= 18);
  const hi = index.toFixed(1);
  if (withYards.length) {
    const target = targetYards(index);
    const best = withYards.reduce((a, b) => (Math.abs(b.y - target) < Math.abs(a.y - target) ? b : a));
    return { teeId: best.t.id, target, why: `For your ${hi} handicap: about ${target.toLocaleString('en-US')} yards` };
  }
  const tr = targetRating(index);
  const best = pool.reduce((a, b) => (Math.abs(b.rating - tr) < Math.abs(a.rating - tr) ? b : a));
  return { teeId: best.id, target: null, why: `For your ${hi} handicap (by course rating)` };
}

export type CourseHistory = {
  played: number;
  best18: { gross: number; date: string; key: string } | null;
  avg18: number | null;
  best9: { gross: number; date: string; key: string } | null;
  last: string | null;
  /** My average score on each hole (holes played at least once). */
  holes: { number: number; par: number; avg: number; n: number }[];
};

const total = (r: TrophyRound) => r.gross.reduce((s, g) => s + g, 0);

/** My rounds at one course: count, best and average 18, best 9, last played, and my average on each hole. */
export function courseHistory(rounds: TrophyRound[]): CourseHistory {
  const done = rounds.filter((r) => r.gross.length && r.gross.length === r.holes.length);
  const eighteen = done.filter((r) => r.holes.length === 18);
  const nine = done.filter((r) => r.holes.length === 9);
  const pick = (rs: TrophyRound[]) => rs.reduce<{ gross: number; date: string; key: string } | null>((b, r) => {
    const g = total(r);
    return !b || g < b.gross || (g === b.gross && r.date > b.date) ? { gross: g, date: r.date, key: r.key } : b;
  }, null);
  const per = new Map<number, { par: number; sum: number; n: number }>();
  for (const r of done) r.holes.forEach((h, i) => {
    const x = per.get(h.number) ?? { par: h.par, sum: 0, n: 0 };
    x.sum += r.gross[i]!;
    x.n += 1;
    per.set(h.number, x);
  });
  return {
    played: done.length,
    best18: pick(eighteen),
    avg18: eighteen.length ? Math.round((eighteen.reduce((s, r) => s + total(r), 0) / eighteen.length) * 10) / 10 : null,
    best9: pick(nine),
    last: done.reduce<string | null>((m, r) => (!m || r.date > m ? r.date : m), null),
    holes: [...per.entries()].sort((a, b) => a[0] - b[0]).map(([number, x]) => ({ number, par: x.par, avg: Math.round((x.sum / x.n) * 10) / 10, n: x.n })),
  };
}

export type FinderCourse = { id: string; name: string; lat: number | null; lon: number | null; favorite: boolean };

/** Favorites first, then nearest (when I shared my location; courses with no location after), then by name. */
export function sortCourses<T extends FinderCourse>(list: T[], me: LatLon | null): (T & { miles: number | null })[] {
  const withMiles = list.map((c) => ({ ...c, miles: me && c.lat !== null && c.lon !== null ? milesBetween(me, { lat: c.lat, lon: c.lon }) : null }));
  const far = Number.POSITIVE_INFINITY;
  return withMiles.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (a.miles ?? far) - (b.miles ?? far) || a.name.localeCompare(b.name));
}

const STOP = new Set(['golf', 'course', 'club', 'country', 'cc', 'gc', 'the', 'at', 'of', 'and', 'resort', 'links', '&']);
const words = (s: string) => new Set(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[–—-]/g, ' ').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter((w) => w && !STOP.has(w)));

/** How well a lookup result's names match our course name: shared words over our words (0 to 1). */
export function nameMatch(ours: string, club: string, course: string): number {
  const a = words(ours);
  if (!a.size) return 0;
  const b = new Set([...words(club), ...words(course)]);
  return [...a].filter((w) => b.has(w)).length / a.size;
}

/**
 * The lookup result that is our course: the best name match at 0.6 or more. A tie is broken by distance when we know
 * roughly where the course is; otherwise there's no match (better none than the wrong course).
 */
export function bestMatch<T extends { clubName: string; courseName: string; lat?: number | null; lon?: number | null }>(ours: string, results: T[], near?: LatLon | null): T | null {
  const scored = results.map((r) => ({ r, s: nameMatch(ours, r.clubName, r.courseName) })).filter((x) => x.s >= 0.6);
  if (!scored.length) return null;
  const top = Math.max(...scored.map((x) => x.s));
  const tied = scored.filter((x) => x.s === top).map((x) => x.r);
  if (tied.length === 1) return tied[0]!;
  if (!near) return null;
  const placed = tied.filter((r) => r.lat != null && r.lon != null);
  if (!placed.length) return null;
  return placed.reduce((a, b) => (yardsBetween(near, { lat: b.lat!, lon: b.lon! }) < yardsBetween(near, { lat: a.lat!, lon: a.lon! }) ? b : a));
}

/** Our tee for a lookup tee: same name (ignoring case and "(W)") and same par. */
export const sameTee = (ours: { name: string; par: number }, theirs: { name: string; par: number }) =>
  ours.par === theirs.par && ours.name.trim().toLowerCase() === theirs.name.trim().toLowerCase();

/**
 * Lookup results that could be one of our courses: within 25 miles of it when we know where it is, otherwise within
 * 250 miles of home (the tour plays around Huntsville). Results with no location are dropped. Stops a course named
 * "Colonial" from matching one in Australia or Texas.
 */
export function nearbyResults<T extends { lat?: number | null; lon?: number | null }>(results: T[], near: LatLon | null, home: LatLon): T[] {
  return results.filter((r) => r.lat != null && r.lon != null && milesBetween(near ?? home, { lat: r.lat, lon: r.lon }) <= (near ? 25 : 250));
}

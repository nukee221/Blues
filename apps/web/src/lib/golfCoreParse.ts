/**
 * GolfCore (https://api.golfcore.org/v1): reading its answers, and comparing a course's stored tees with GolfCore's.
 * Pure (tested). Any GolfCore value can be null: a null is never filled with a guess.
 */
import { z } from 'zod';

const n = z.number().nullish().catch(null);
const s = z.string().nullish().catch(null);
const holeSchema = z.object({ position: n, number: n, par: n, stroke_index: n, handicap: n, yards: n }).passthrough();
const teeSchema = z.object({ name: s, gender: s, yards: n, par: n, rating: n, slope: n, holes: z.array(holeSchema).nullish().catch(null) }).passthrough();
const layoutSchema = z.object({ name: s, par: n, yards: n, holes: z.array(holeSchema).nullish().catch(null), tees: z.array(teeSchema).nullish().catch(null) }).passthrough();
const summarySchema = z.object({ slug: z.string(), name: s, url: s, city: s, region: s, lat: n, lng: n, hole_count: n, par_total: n }).passthrough();
const detailSchema = summarySchema.extend({ layouts: z.array(layoutSchema).nullish().catch(null) });

export type GcSummary = { slug: string; name: string; url: string | null; city: string | null; region: string | null; lat: number | null; lon: number | null; holes: number | null; par: number | null };
export type GcHole = { number: number; par: number | null; si: number | null; yards: number | null };
export type GcTee = { key: string; layout: string; name: string; gender: 'M' | 'F' | null; rating: number | null; slope: number | null; par: number | null; yards: number | null; holes: GcHole[] };
export type GcCourse = GcSummary & { tees: GcTee[] };

/** The list in an answer, wherever GolfCore put it ({data}, {courses}, {results} or the array itself). */
function listIn(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  const o = (body ?? {}) as Record<string, unknown>;
  for (const k of ['data', 'courses', 'results', 'items']) if (Array.isArray(o[k])) return o[k] as unknown[];
  return [];
}
function objectIn(body: unknown): unknown {
  const o = (body ?? {}) as Record<string, unknown>;
  for (const k of ['data', 'course']) if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) return o[k];
  return body;
}

const summary = (c: z.infer<typeof summarySchema>): GcSummary => ({
  slug: c.slug, name: c.name ?? c.slug, url: c.url && c.url.startsWith('https://www.golfcore.org/') ? c.url : null,
  city: c.city ?? null, region: c.region ?? null, lat: c.lat ?? null, lon: c.lng ?? null, holes: c.hole_count ?? null, par: c.par_total ?? null,
});

export function parseSearch(body: unknown): GcSummary[] {
  return listIn(body).flatMap((x) => { const r = summarySchema.safeParse(x); return r.success ? [summary(r.data)] : []; });
}

const holesOf = (hs: z.infer<typeof holeSchema>[] | null | undefined): GcHole[] =>
  (hs ?? []).map((h, i) => ({ number: h.position ?? h.number ?? i + 1, par: h.par ?? null, si: h.stroke_index ?? h.handicap ?? null, yards: h.yards ?? null }))
    .sort((a, b) => a.number - b.number);

/** One course with every layout's tees. A tee with no hole list of its own uses the layout's card (but no yards). */
export function parseCourse(body: unknown): GcCourse | null {
  const r = detailSchema.safeParse(objectIn(body));
  if (!r.success) return null;
  const many = (r.data.layouts ?? []).length > 1;
  const tees = (r.data.layouts ?? []).flatMap((l) => {
    const card = holesOf(l.holes);
    return (l.tees ?? []).map((t): GcTee => {
      const own = holesOf(t.holes);
      const gender = t.gender === 'M' || t.gender === 'F' ? t.gender : null;
      const name = t.name ?? 'Tee';
      return {
        key: `${l.name ?? ''}|${name}|${gender ?? ''}`, layout: many ? (l.name ?? '') : '', name, gender,
        rating: t.rating ?? null, slope: t.slope ?? null, par: t.par ?? l.par ?? null, yards: t.yards ?? null,
        holes: own.length ? own : card.map((h) => ({ ...h, yards: null })),
      };
    });
  });
  return { ...summary(r.data), tees };
}

/**
 * GolfCore spells roman-numeral tees with spaces ("I I", "I V / V"); ours are "II", "IV/V". Close up the spaces
 * between single roman letters and around "/" (other names are left alone).
 */
export function compactRoman(name: string): string {
  let out = name.trim().replace(/\s*\/\s*/g, '/');
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/(^|[\s/])([ivxIVX]+)\s+(?=[ivxIVX]+(?:$|[\s/]))/g, '$1$2');
  }
  return out;
}
/** Two tee names that are the same tee name (case, roman-numeral spacing). */
export const sameTeeName = (a: string, b: string) => compactRoman(a).toLowerCase() === compactRoman(b).toLowerCase();

/** The name a GolfCore tee gets in the app: women's tees "(W)", like GolfCourseAPI imports; roman numerals closed up. */
export const gcTeeName = (t: GcTee) => `${compactRoman(t.name)}${t.gender === 'F' ? ' (W)' : ''}`;

/** The old tee's new name when a GolfCore tee takes its name: "X (old import)", then " 2", " 3", … if taken (as merge_courses does). */
export function oldImportName(name: string, taken: string[]): string {
  const base = `${name} (old import)`;
  const used = (n: string) => taken.some((t) => t.toLowerCase() === n.toLowerCase());
  if (!used(base)) return base;
  for (let i = 2; ; i++) if (!used(`${base} ${i}`)) return `${base} ${i}`;
}

export type StoredTee = { id: string; name: string; rating: number; slope: number; par: number; yards: number | null; holes: { number: number; par: number; strokeIndex: number; yards: number | null }[]; protectedBy: string | null };

/** GolfCore's tee for a stored one: same name (a stored "(W)" means the women's tee), men's first. */
export function matchTee(stored: StoredTee, tees: GcTee[]): GcTee | null {
  const women = /\(w\)\s*$/i.test(stored.name);
  const base = stored.name.replace(/\s*\((old import|old card)\)(\s+\d+)?\s*/gi, ' ').replace(/\s*\((w|m)\)\s*/gi, ' ').trim();
  const same = tees.filter((t) => sameTeeName(t.name, base));
  if (women) return same.find((t) => t.gender === 'F') ?? null;
  return same.find((t) => t.gender === 'M') ?? same.find((t) => t.gender === null) ?? same[0] ?? null;
}

export type HoleDiff = { number: number; par: [number | null, number | null]; si: [number | null, number | null]; yards: [number | null, number | null] };
export type TeeDiff = {
  stored: StoredTee; gc: GcTee;
  rating: boolean; slope: boolean; yards: boolean;
  /** Holes where par or stroke index differ: flagged, never applied on their own. */
  parSi: number[];
  /** Holes with no stored yards that GolfCore has: safe to fill even on a protected tee (yards don't change scores). */
  fillYards: number[];
  /** Holes whose stored yards differ from GolfCore's. */
  changeYards: number[];
  holes: HoleDiff[];
};

export function diffTee(stored: StoredTee, gc: GcTee): TeeDiff {
  const holes = stored.holes.map((h): HoleDiff => {
    const g = gc.holes.find((x) => x.number === h.number);
    return { number: h.number, par: [h.par, g?.par ?? null], si: [h.strokeIndex, g?.si ?? null], yards: [h.yards, g?.yards ?? null] };
  });
  const differs = (a: number | null, b: number | null) => b !== null && a !== b;
  return {
    stored, gc,
    rating: gc.rating !== null && Number(stored.rating) !== gc.rating,
    slope: gc.slope !== null && stored.slope !== gc.slope,
    yards: gc.yards !== null && stored.yards !== gc.yards,
    parSi: holes.filter((h) => differs(h.par[0], h.par[1]) || differs(h.si[0], h.si[1])).map((h) => h.number),
    fillYards: holes.filter((h) => h.yards[0] === null && h.yards[1] !== null).map((h) => h.number),
    changeYards: holes.filter((h) => h.yards[0] !== null && differs(h.yards[0], h.yards[1])).map((h) => h.number),
    holes,
  };
}

/** A GolfCore tee complete enough to add as a new tee: rating, slope, and par and stroke index on every hole (9 or 18). */
export function canAdd(t: GcTee): string | null {
  if (t.rating === null || t.slope === null) return 'No rating or slope';
  if (t.holes.length !== 9 && t.holes.length !== 18) return 'No full scorecard';
  if (t.holes.some((h) => h.par === null || h.si === null)) return 'Par or stroke index missing on some holes';
  const sis = t.holes.map((h) => h.si);
  if (new Set(sis).size !== sis.length) return 'Stroke index repeats';
  return null;
}

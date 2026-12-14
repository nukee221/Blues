/**
 * Admin › Courses sorted three ways (Stephen, 2026-12-14): Needs information (the scorecard is short), Needs holes
 * marked (scorecard fine, the map is missing tees or greens), Complete. Each row says exactly what is missing.
 */
export type CheckGroup = 'info' | 'map' | 'complete';
export type CheckCourse = {
  lat: number | null;
  lon: number | null;
  tees: { name: string; rating: number; slope: number; par: number; holes: { number: number; par: number; stroke_index: number }[] }[];
  points: { hole: number; kind: string }[];
};

export const GROUP_TEXT: Record<CheckGroup, string> = { info: 'Needs information', map: 'Needs holes marked', complete: 'Complete' };

/** [10..18] → "holes 10–18"; [3, 7, 10, 11, 12] → "holes 3, 7, 10–12". */
export function holeRanges(nums: number[]): string {
  const s = [...new Set(nums)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j]! + 1) j++;
    parts.push(j > i + 1 ? `${s[i]}–${s[j]}` : j === i + 1 ? `${s[i]}, ${s[j]}` : `${s[i]}`);
    i = j;
  }
  return `${s.length === 1 ? 'hole' : 'holes'} ${parts.join(', ')}`;
}

export function checkCourse(c: CheckCourse): { group: CheckGroup; missing: string[] } {
  if (!c.tees.length) return { group: 'info', missing: ['No tees'] };
  // A 9-hole course has 9; otherwise 18.
  const size = c.tees.some((t) => t.holes.some((h) => h.number > 9)) ? 18 : 9;
  const info: string[] = [];
  for (const t of c.tees) {
    const have = new Set(t.holes.map((h) => h.number));
    const gone = Array.from({ length: size }, (_, i) => i + 1).filter((n) => !have.has(n));
    if (gone.length) info.push(`${t.name}: ${holeRanges(gone)} missing`);
    if (!(Number(t.rating) > 0)) info.push(`${t.name}: no rating`);
    if (!(t.slope > 0)) info.push(`${t.name}: no slope`);
    if (new Set(t.holes.map((h) => h.stroke_index)).size < t.holes.length) info.push(`${t.name}: stroke index repeats`);
  }
  if (c.lat == null || c.lon == null) info.push('No map location');
  const kinds = new Map<number, Set<string>>();
  for (const p of c.points) kinds.set(p.hole, (kinds.get(p.hole) ?? new Set()).add(p.kind));
  const done = Array.from({ length: size }, (_, i) => i + 1).filter((n) => kinds.get(n)?.has('tee') && kinds.get(n)?.has('green')).length;
  const map = done < size ? [`Holes marked: ${done} of ${size}`] : [];
  if (info.length) return { group: 'info', missing: [...info, ...map] };
  return map.length ? { group: 'map', missing: map } : { group: 'complete', missing: [] };
}

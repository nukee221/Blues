/** Vegas (Batch 7 step 4): four players, two teams of two. On each hole a team's two scores make a number, low digit
 * first (4 and 5 make 45). The lower number wins the difference in points; each player on the winning team gets it,
 * each loser gives it. Options the group picks: partners stay or change every 6 holes; a birdie (or only an eagle)
 * flips the other team's number high digit first (both teams flipping cancels out); scores of 10 or more go high digit
 * first (4 and 11 make 114), are capped at 9, or are capped at double par. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';
import type { Team } from '@/lib/games/bestBall';

export type VegasSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  teams: Record<string, Team>;
  switch: 'none' | 'six';
  flip: 'none' | 'birdie' | 'eagle';
  big: 'high_first' | 'cap9' | 'double_par';
  counts: 'net' | 'gross';
  strokes: Record<string, number>;
};

export type VegasHole = {
  hole: number;
  a: string[];
  b: string[];
  /** The teams' numbers, null while a score is missing. */
  numA: number | null;
  numB: number | null;
  flippedA: boolean;
  flippedB: boolean;
  /** Team A's side of the hole: positive when A's number is lower. */
  diff: number;
};

/** A team's number from its two scores. */
export function vegasNumber(x: number, y: number, flipped: boolean): number {
  const lo = Math.min(x, y);
  const hi = Math.max(x, y);
  return Number(flipped || hi >= 10 ? `${hi}${lo}` : `${lo}${hi}`);
}

/** The teams on a hole: as set for holes 1–6; with switching, the first player of team 1 changes partner on 7 and 13. */
export function vegasTeams(order: string[], s: VegasSettings, i: number): { a: string[]; b: string[] } {
  const a = order.filter((id) => s.teams[id] === 'A');
  const b = order.filter((id) => s.teams[id] === 'B');
  const seg = s.switch === 'six' ? Math.min(2, Math.floor(i / 6)) : 0;
  if (seg === 0 || a.length !== 2 || b.length !== 2) return { a, b };
  const [p, q] = a as [string, string];
  const [r, t] = b as [string, string];
  return seg === 1 ? { a: [p, r], b: [q, t] } : { a: [p, t], b: [q, r] };
}

export function vegasBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: VegasSettings) {
  const order = players.map((p) => p.id).filter((id) => s.teams[id]);
  const totals: Record<string, number> = Object.fromEntries(order.map((id) => [id, 0]));
  const counted = (id: string, i: number): number | null => {
    const g = scores[id]?.[i];
    if (g == null) return null;
    const hcp = s.counts === 'net' ? (s.strokes[id] ?? 0) : 0;
    const n = g - (hcp ? strokesOn(hcp, rankIn(holes, holes[i]!.strokeIndex), holes.length) : 0);
    if (s.big === 'cap9') return Math.min(n, 9);
    if (s.big === 'double_par') return Math.min(n, 2 * holes[i]!.par);
    return n;
  };
  const ok = order.length === 4;
  const out: VegasHole[] = holes.map((h, i) => {
    const { a, b } = vegasTeams(order, s, i);
    const sa = a.map((id) => counted(id, i));
    const sb = b.map((id) => counted(id, i));
    const open = { hole: h.number, a, b, numA: null, numB: null, flippedA: false, flippedB: false, diff: 0 };
    if (!ok || a.length !== 2 || b.length !== 2 || [...sa, ...sb].some((x) => x === null)) return open;
    // Flipping goes on the real (gross) scores; a 0-or-lower net score still needs a digit.
    const need = s.flip === 'birdie' ? 1 : s.flip === 'eagle' ? 2 : 0;
    const made = (team: string[]) => need > 0 && team.some((id) => scores[id]![i]! <= h.par - need);
    const ma = made(a);
    const mb = made(b);
    const flippedA = mb && !ma;
    const flippedB = ma && !mb;
    const d = (x: number) => Math.max(1, x);
    const numA = vegasNumber(d(sa[0]!), d(sa[1]!), flippedA);
    const numB = vegasNumber(d(sb[0]!), d(sb[1]!), flippedB);
    const diff = numB - numA;
    for (const id of a) totals[id] = totals[id]! + diff;
    for (const id of b) totals[id] = totals[id]! - diff;
    return { hole: h.number, a, b, numA, numB, flippedA, flippedB, diff };
  });
  return { holes: out, totals, order };
}

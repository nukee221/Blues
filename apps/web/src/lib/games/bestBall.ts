/** Best ball (Batch 7 step 4): two teams; on each hole a team's score is its best ball (or best 2 added together).
 * Match play (holes won) or total score; net or gross. A hole counts once everyone has a score, in order. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';

export type Team = 'A' | 'B';
export type BestBallSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  teams: Record<string, Team>;
  balls: 1 | 2;
  format: 'match' | 'total';
  counts: 'net' | 'gross';
  strokes: Record<string, number>;
};

export type BestBallResult = {
  a: string[];
  b: string[];
  /** Team A's side: holes up (match) or strokes ahead (total). */
  status: number;
  totalA: number;
  totalB: number;
  thru: number;
  done: boolean;
  holes: ({ a: number; b: number } | null)[];
};

export function bestBallBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: BestBallSettings): BestBallResult {
  const a = players.filter((p) => s.teams[p.id] === 'A').map((p) => p.id);
  const b = players.filter((p) => s.teams[p.id] === 'B').map((p) => p.id);
  const balls = (team: string[]) => Math.min(s.balls, team.length);
  const net = (id: string, i: number): number | null => {
    const g = scores[id]?.[i];
    if (g == null) return null;
    const hcp = s.counts === 'net' ? (s.strokes[id] ?? 0) : 0;
    return g - (hcp ? strokesOn(hcp, rankIn(holes, holes[i]!.strokeIndex), holes.length) : 0);
  };
  const teamScore = (team: string[], i: number): number | null => {
    const xs = team.map((id) => net(id, i));
    if (xs.some((x) => x === null)) return null;
    return (xs as number[]).sort((x, y) => x - y).slice(0, balls(team)).reduce((t, x) => t + x, 0);
  };
  let status = 0;
  let totalA = 0;
  let totalB = 0;
  let thru = 0;
  let open = a.length === 0 || b.length === 0;
  const per = holes.map((_, i) => {
    if (open) return null;
    const sa = teamScore(a, i);
    const sb = teamScore(b, i);
    if (sa === null || sb === null) {
      open = true;
      return null;
    }
    totalA += sa;
    totalB += sb;
    status += s.format === 'match' ? Math.sign(sb - sa) : sb - sa;
    thru++;
    return { a: sa, b: sb };
  });
  return { a, b, status, totalA, totalB, thru, done: thru === holes.length, holes: per };
}

/** Each player on the losing team pays the stake, split evenly among the winners (to the cent). */
export function settleTeams(winners: string[], losers: string[], stakeCents: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of losers) out[l] = -stakeCents;
  const pot = stakeCents * losers.length;
  const each = Math.floor(pot / Math.max(1, winners.length));
  let left = pot - each * winners.length;
  for (const w of winners) {
    out[w] = each + (left > 0 ? 1 : 0);
    if (left > 0) left--;
  }
  return out;
}

/** Split players into two teams at random, as even as possible. */
export function randomTeams(ids: string[], rand: () => number = Math.random): Record<string, Team> {
  const xs = [...ids];
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return Object.fromEntries(xs.map((id, i) => [id, i < Math.ceil(xs.length / 2) ? 'A' : 'B']));
}

import { netScore, strokesOnHole } from './handicap';
import { round2 } from './points';
import { stablefordPoints, type StablefordTable } from './stableford';
import type { PlayerCard } from './strokePlay';
import type { TeeInfo } from './types';

export type TeamEntry = { teamId: string; playerIds: string[] };

export type BestBallRow = {
  teamId: string;
  /** Holes where every player on the team has a score. */
  thru: number;
  /** Counting strokes (net or gross) over those holes. */
  strokes: number;
  /** strokes − par × scores per hole. */
  toPar: number;
  /** The team's counting strokes per hole (index = hole − 1); null where not finished. */
  holeScores: (number | null)[];
  position: number;
  tied: boolean;
};

/**
 * A round's best-ball standings: on each hole the best `perHole` scores (net or gross) of the team's
 * players add up. A hole counts once every player on the team has a score there (pass only players
 * still in). Fewest strokes to par first, equal totals tied, not started last.
 */
export function bestBallLeaderboard(teams: TeamEntry[], cards: PlayerCard[], tee: TeeInfo, mode: 'gross' | 'net', perHole: number): BestBallRow[] {
  const byId = new Map(cards.map((c) => [c.playerId, c]));
  const rows: BestBallRow[] = teams.map((t) => {
    const team = t.playerIds.map((id) => byId.get(id)).filter((c): c is PlayerCard => c !== undefined);
    const holeScores: (number | null)[] = Array(18).fill(null);
    let thru = 0;
    let strokes = 0;
    let par = 0;
    if (team.length >= perHole) {
      for (const hole of tee.holes) {
        const scores: number[] = [];
        for (const c of team) {
          const g = c.gross[hole.number - 1];
          if (g === null || g === undefined) break;
          scores.push(mode === 'net' ? netScore(g, strokesOnHole(c.playing, hole.strokeIndex, tee.holes.length)) : g);
        }
        if (scores.length < team.length) continue;
        const s = scores.sort((a, b) => a - b).slice(0, perHole).reduce((a, b) => a + b, 0);
        holeScores[hole.number - 1] = s;
        strokes += s;
        par += hole.par * perHole;
        thru += 1;
      }
    }
    return { teamId: t.teamId, thru, strokes, toPar: strokes - par, holeScores, position: 0, tied: false };
  });
  const started = rows.filter((r) => r.thru > 0).sort((a, b) => a.toPar - b.toPar);
  started.forEach((r, i) => {
    const prev = started[i - 1];
    if (prev && prev.toPar === r.toPar) {
      r.position = prev.position;
      r.tied = prev.tied = true;
    } else r.position = i + 1;
  });
  const rest = rows.filter((r) => r.thru === 0);
  rest.forEach((r) => (r.position = started.length + 1));
  return [...started, ...rest];
}

export type ShambleRow = {
  teamId: string;
  /** Holes where every player on the team has a score. */
  thru: number;
  points: number;
  /** The team's counting points per hole (index = hole − 1); null where not finished. */
  holePoints: (number | null)[];
  position: number;
  tied: boolean;
};

/**
 * A round's shamble standings (Stableford by team): on each hole every player's Stableford points
 * (net or gross) are worked out and the best `perHole` of them add up. A hole counts once every
 * player on the team has a score there. Most points first, equal points tied, not started last.
 */
export function shambleLeaderboard(
  teams: TeamEntry[],
  cards: PlayerCard[],
  tee: TeeInfo,
  mode: 'gross' | 'net',
  perHole: number,
  table: StablefordTable,
): ShambleRow[] {
  const byId = new Map(cards.map((c) => [c.playerId, c]));
  const rows: ShambleRow[] = teams.map((t) => {
    const team = t.playerIds.map((id) => byId.get(id)).filter((c): c is PlayerCard => c !== undefined);
    const holePoints: (number | null)[] = Array(18).fill(null);
    let thru = 0;
    let points = 0;
    if (team.length >= perHole) {
      for (const hole of tee.holes) {
        const pts: number[] = [];
        for (const c of team) {
          const g = c.gross[hole.number - 1];
          if (g === null || g === undefined) break;
          const score = mode === 'net' ? netScore(g, strokesOnHole(c.playing, hole.strokeIndex, tee.holes.length)) : g;
          pts.push(stablefordPoints(score - hole.par, table));
        }
        if (pts.length < team.length) continue;
        const p = pts.sort((a, b) => b - a).slice(0, perHole).reduce((a, b) => a + b, 0);
        holePoints[hole.number - 1] = p;
        points += p;
        thru += 1;
      }
    }
    return { teamId: t.teamId, thru, points, holePoints, position: 0, tied: false };
  });
  const started = rows.filter((r) => r.thru > 0).sort((a, b) => b.points - a.points);
  started.forEach((r, i) => {
    const prev = started[i - 1];
    if (prev && prev.points === r.points) {
      r.position = prev.position;
      r.tied = prev.tied = true;
    } else r.position = i + 1;
  });
  const rest = rows.filter((r) => r.thru === 0);
  rest.forEach((r) => (r.position = started.length + 1));
  return [...started, ...rest];
}

export type TeamPlacing = { teamId: string; position: number };

/**
 * Season points for a team event. 'average': each team covers as many finishing places as it has
 * players and each player gets the average of those places' points; tied teams share every place
 * they cover together. 'full': every player gets the team place's points; tied teams share the
 * average of the team places they cover. 'winners_share': the winning team's players share 1st and 2nd (a team of
 * 2 that wins: (500 + 300) / 2), every other team as 'full' from the place after the winners (the runner-up still gets
 * 2nd in full, as Squabbit gave it in 2026). Missing table entries count as 0.
 */
export type TeamPointsMode = 'average' | 'full' | 'winners_share';

export function teamAwardPoints(
  placings: TeamPlacing[],
  members: Record<string, string[]>,
  table: readonly number[],
  mode: TeamPointsMode,
): { playerId: string; points: number }[] {
  const sorted = [...placings].sort((a, b) => a.position - b.position);
  const avg = (from: number, count: number) => {
    let sum = 0;
    for (let i = 0; i < count; i++) sum += table[from + i] ?? 0;
    return count > 0 ? round2(sum / count) : 0;
  };
  const out: { playerId: string; points: number }[] = [];
  let slot = 0; // player places used so far (average)
  let teamSlot = 0; // team places used so far (full)
  for (let i = 0; i < sorted.length; ) {
    const group = sorted.filter((p) => p.position === sorted[i]!.position);
    const players = group.flatMap((p) => members[p.teamId] ?? []);
    // Winners share: the winning team(s) average one place more than their number (1st and 2nd for one winner), and the
    // next team still starts at the place right after the winners (the runner-up gets 2nd in full). That overlap is how
    // Squabbit gave it (2026: winners 400, tied runners-up 245 = (2nd + 3rd) / 2): on purpose, not a slip.
    const share = mode === 'winners_share' && i === 0;
    const points = mode === 'average' ? avg(slot, players.length) : share ? avg(0, group.length + 1) : avg(teamSlot, group.length);
    for (const playerId of players) out.push({ playerId, points });
    slot += players.length;
    teamSlot += group.length;
    i += group.length;
  }
  return out;
}

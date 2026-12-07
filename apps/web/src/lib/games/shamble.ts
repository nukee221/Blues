/** Shamble (Batch 7 step 4): everyone tees off, the team picks one drive, then each player plays their own ball in.
 * Two teams, or one team against the course. On each hole the best 1 or 2 scores count, as Stableford points (the
 * tour's table unless the group changes it), total strokes, or match play (two teams). Net uses a share of each
 * player's strokes (75% unless the group changes it). Drives: not tracked, tracked, or a minimum each. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';
import { stablefordPoints, type StablefordPoints } from '@/lib/games/stableford';
import type { Team } from '@/lib/games/bestBall';

export const SHAMBLE_POINTS: StablefordPoints = { albatross: 8, eagle: 6, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 };

export type ShambleSettings = {
  mode: 'two' | 'one';
  teams: Record<string, Team>;
  scoring: 'stableford' | 'stroke' | 'match';
  balls: 1 | 2;
  points: StablefordPoints;
  counts: 'net' | 'gross';
  percent: number;
  strokes: Record<string, number>;
  drives: 'off' | 'track' | 'min';
  minDrives: number;
  fourClub: boolean;
  money: 'player' | 'point';
  /** Whose drive was used, by "A:7" (team and hole number). */
  driveUsed?: Record<string, string>;
};

/** Strokes a player gets for the game: the share of their strokes, rounded. */
export const shambleStrokes = (s: ShambleSettings, id: string) => (s.counts === 'net' ? Math.round(((s.strokes[id] ?? 0) * s.percent) / 100) : 0);

export type ShambleTeamLine = {
  team: Team;
  ids: string[];
  /** Points (stableford) or strokes (stroke and match) from the counting scores. */
  total: number;
  /** Par for the counting scores on the holes played (stroke play to par). */
  par: number;
  thru: number;
  holes: (number | null)[];
};

export function shambleBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: ShambleSettings) {
  const ids = players.map((p) => p.id);
  const teamsOf: Team[] = s.mode === 'one' ? ['A'] : ['A', 'B'];
  const members = (t: Team) => (s.mode === 'one' ? ids : ids.filter((id) => s.teams[id] === t));
  const net = (id: string, i: number): number | null => {
    const g = scores[id]?.[i];
    if (g == null) return null;
    const st = shambleStrokes(s, id);
    return g - (st ? strokesOn(st, rankIn(holes, holes[i]!.strokeIndex), holes.length) : 0);
  };
  const lines: ShambleTeamLine[] = teamsOf.map((t) => {
    const team = members(t);
    const n = Math.min(s.balls, team.length);
    let total = 0;
    let par = 0;
    let thru = 0;
    const per = holes.map((h, i) => {
      const xs = team.map((id) => net(id, i));
      if (team.length === 0 || xs.some((x) => x === null)) return null;
      const best = (xs as number[]).sort((a, b) => a - b).slice(0, n);
      const v = s.scoring === 'stableford' ? best.reduce((sum, x) => sum + stablefordPoints(x - h.par, s.points), 0) : best.reduce((sum, x) => sum + x, 0);
      total += v;
      par += h.par * n;
      thru++;
      return v;
    });
    return { team: t, ids: team, total, par, thru, holes: per };
  });
  // Match play: holes won, in order, while both teams have scores.
  let match: { status: number; thru: number } | null = null;
  if (s.mode === 'two' && s.scoring === 'match') {
    let status = 0;
    let thru = 0;
    for (let i = 0; i < holes.length; i++) {
      const a = lines[0]!.holes[i];
      const b = lines[1]!.holes[i];
      if (a == null || b == null) break;
      status += Math.sign(b - a);
      thru++;
    }
    match = { status, thru };
  }
  return { lines, match };
}

/** Team A's margin over team B (positive: A ahead): points, strokes or holes up. Null until both have played. */
export function shambleMargin(s: ShambleSettings, r: ReturnType<typeof shambleBoard>): number | null {
  if (s.mode !== 'two') return null;
  const [a, b] = r.lines as [ShambleTeamLine, ShambleTeamLine];
  if (s.scoring === 'match') return r.match && r.match.thru > 0 ? r.match.status : null;
  if (a.thru === 0 || b.thru === 0 || a.thru !== b.thru) return null;
  return s.scoring === 'stableford' ? a.total - b.total : b.total - a.total;
}

/** Drives used on a team's holes, as scramble's minimum check wants them: null for holes not finished yet. */
export function shambleDrives(holes: HoleInfo[], s: ShambleSettings, line: ShambleTeamLine): (string | null)[] {
  return holes.map((h, i) => {
    const d = s.driveUsed?.[`${line.team}:${h.number}`] ?? null;
    return line.holes[i] == null ? d : d ?? '';
  });
}

/** Scramble (Batch 7 step 4): each team plays one ball, so it has one score a hole. Teams can be any size, with people
 * from the round or typed in by name. One team plays against par; two or more play total score (or match play when
 * there are exactly two). Handicap optional: a share of each player's handicap, lowest first (e.g. 20%, 15%, 10%, 5%).
 * Optional minimum drives per player, with the app tracking whose drive was used. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';

export type ScrambleMember = { key: string; name: string; hcp: number };
export type ScrambleTeam = { name: string; members: ScrambleMember[] };
export type ScrambleSettings = {
  teams: ScrambleTeam[];
  /** gross: no handicap; percent: team handicap from the percents (lowest handicap first). */
  handicap: 'gross' | 'percent';
  percents: number[];
  /** Drives each player must have used (0: not tracked). */
  minDrives: number;
  format: 'total' | 'match';
};
/** Per team: a score and whose drive was used, by hole index. */
export type ScrambleScores = Record<number, { score: (number | null)[]; drive: (string | null)[] }>;

export const STANDARD_PERCENTS = [20, 15, 10, 5];

export function teamHandicap(hcps: number[], percents: number[]): number {
  const sorted = [...hcps].sort((a, b) => a - b);
  return Math.round(sorted.reduce((t, h, i) => t + (h * (percents[i] ?? 0)) / 100, 0));
}

export type ScrambleLine = { team: number; hcp: number; gross: number; net: number; par: number; thru: number; done: boolean };

export function scrambleBoard(holes: HoleInfo[], s: ScrambleSettings, scores: ScrambleScores) {
  const lines: ScrambleLine[] = s.teams.map((t, ti) => {
    const hcp = s.handicap === 'percent' ? teamHandicap(t.members.map((m) => m.hcp), s.percents) : 0;
    let gross = 0, net = 0, par = 0, thru = 0;
    holes.forEach((h, i) => {
      const g = scores[ti]?.score[i];
      if (g == null) return;
      gross += g;
      net += g - (hcp ? strokesOn(hcp, rankIn(holes, h.strokeIndex), holes.length) : 0);
      par += h.par;
      thru++;
    });
    return { team: ti, hcp, gross, net, par, thru, done: thru === holes.length };
  });
  // Match play (two teams): holes won on net, in order, while both have a score.
  let match: { status: number; thru: number } | null = null;
  if (s.format === 'match' && s.teams.length === 2) {
    let status = 0, thru = 0;
    for (let i = 0; i < holes.length; i++) {
      const a = scores[0]?.score[i];
      const b = scores[1]?.score[i];
      if (a == null || b == null) break;
      const st = (hcp: number) => (hcp ? strokesOn(hcp, rankIn(holes, holes[i]!.strokeIndex), holes.length) : 0);
      status += Math.sign(b - st(lines[1]!.hcp) - (a - st(lines[0]!.hcp)));
      thru++;
    }
    match = { status, thru };
  }
  return { lines, match };
}

/** Winning team(s): lowest net (or the match leader); none until a team has a score, or when tied. */
export function scrambleWinner(s: ScrambleSettings, r: ReturnType<typeof scrambleBoard>): number | null {
  if (s.teams.length < 2) return null;
  if (r.match) return r.match.status > 0 ? 0 : r.match.status < 0 ? 1 : null;
  if (r.lines.some((l) => l.thru === 0)) return null;
  const best = Math.min(...r.lines.map((l) => l.net - l.par));
  const at = r.lines.filter((l) => l.net - l.par === best);
  return at.length === 1 ? at[0]!.team : null;
}

/** Drives used per player on a team. */
export function driveCounts(team: ScrambleTeam, drives: (string | null)[]): Record<string, number> {
  const out = Object.fromEntries(team.members.map((m) => [m.key, 0]));
  for (const d of drives) if (d && d in out) out[d] = out[d]! + 1;
  return out;
}

/** Players who can no longer reach the minimum with the holes left. */
export function shortOnDrives(team: ScrambleTeam, drives: (string | null)[], minDrives: number): string[] {
  if (!minDrives) return [];
  const used = driveCounts(team, drives);
  const left = drives.filter((d) => d === null).length;
  const need = team.members.map((m) => ({ m, need: Math.max(0, minDrives - used[m.key]!) }));
  const total = need.reduce((t, x) => t + x.need, 0);
  return total > left ? need.filter((x) => x.need > 0).map((x) => x.m.name) : [];
}

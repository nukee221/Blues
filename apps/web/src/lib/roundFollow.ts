/** Following a live everyday round by link (0121): pure helpers (tested). */
import type { HoleInfo } from '@hgt/scoring';
import { totals } from '@/lib/casualRound';
import { pastLeft, type RoundPlayerState } from '@/lib/roundCompletion';

/** Everything a follower is sent. The course and hole tell people where the group is. No ids, handicaps, stats or games. */
export type FollowLine = { name: string; leftAfter: number | null; scores: (number | null)[]; gross: number; toPar: number; thru: number };
export type FollowedRound = { course: string; date: string; finished: boolean; hole: number | null; holes: { number: number; par: number }[]; lines: FollowLine[] };

/** A link works only on the day of the round (Central time). */
export const linkOpen = (playDate: string, today: string) => playDate === today;

/**
 * Each player's total, and the hole the group is on: the last hole with a score until everyone still playing has one,
 * then the next (null once the last hole is in, or everyone left). A scramble shows its teams, and a player only if
 * they have scores of their own.
 */
export function followLines(p: { holes: HoleInfo[]; order: number[]; players: RoundPlayerState[]; scores: Record<string, (number | null)[]>; teams?: { name: string; scores: (number | null)[] }[] }): { hole: number | null; lines: FollowLine[] } {
  const line = (name: string, leftAfter: number | null, all: (number | null)[]): FollowLine => {
    const scores = p.holes.map((h, i) => (pastLeft(p.order, leftAfter, h.number) ? null : all[i] ?? null));
    const { gross, toPar, thru } = totals(p.holes, scores, null);
    return { name, leftAfter, scores, gross, toPar, thru };
  };
  const people = p.players.map((x) => line(x.name, x.leftAfter, p.scores[x.id] ?? []));
  const lines = p.teams?.length ? [...p.teams.map((x) => line(x.name, null, x.scores)), ...people.filter((x) => x.thru > 0)] : people;
  const playing = p.players.some((x) => x.leftAfter === null) ? lines.filter((x) => x.leftAfter === null) : [];
  if (!playing.length) return { hole: null, lines };
  const at = (n: number) => p.holes.findIndex((h) => h.number === n);
  const last = p.order.reduce((best, n, i) => (playing.some((x) => x.scores[at(n)] !== null) ? i : best), -1);
  const waiting = last >= 0 && playing.some((x) => x.scores[at(p.order[last]!)] === null);
  return { hole: p.order[waiting ? last : last + 1] ?? null, lines };
}

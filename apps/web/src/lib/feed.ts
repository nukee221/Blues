/** The feed (Batch 7 step 2): pure helpers (tested). */
import type { HoleInfo } from '@hgt/scoring';

export type Highlights = { gross: number; toPar: number; eagles: number; birdies: number; pars: number; bogeys: number; doubles: number; best: string | null };

const list = (ns: number[]) => (ns.length <= 1 ? String(ns[0]) : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`);

/** Score, to par, counts, and the line worth bragging about (eagles, then birdies, then bogey-free). */
export function roundHighlights(holes: HoleInfo[], gross: number[]): Highlights {
  const d = holes.map((h, i) => ({ n: h.number, v: gross[i]! - h.par }));
  const eagles = d.filter((x) => x.v <= -2);
  const birdies = d.filter((x) => x.v === -1);
  const best = eagles.length
    ? `${eagles.some((x) => x.v <= -3) ? 'Albatross' : 'Eagle'} on ${list(eagles.map((x) => x.n))}`
    : birdies.length
      ? `Birdie on ${list(birdies.map((x) => x.n))}`
      : d.every((x) => x.v <= 0)
        ? 'Bogey-free'
        : null;
  return {
    gross: gross.reduce((a, g) => a + g, 0),
    toPar: d.reduce((a, x) => a + x.v, 0),
    eagles: eagles.length,
    birdies: birdies.length,
    pars: d.filter((x) => x.v === 0).length,
    bogeys: d.filter((x) => x.v === 1).length,
    doubles: d.filter((x) => x.v >= 2).length,
    best,
  };
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const KEY = new RegExp(`^(${UUID})\\|(tour|everyday):(${UUID})$`);

/** One player's round in the feed: "<playerId>|tour:<groupId>" or "<playerId>|everyday:<roundId>". */
export const feedItemKey = (playerId: string, roundKey: string) => `${playerId}|${roundKey}`;

export function parseFeedItemKey(key: string): { playerId: string; kind: 'tour' | 'everyday'; id: string } | null {
  const m = KEY.exec(key);
  return m ? { playerId: m[1]!, kind: m[2] as 'tour' | 'everyday', id: m[3]! } : null;
}

import { netScore, strokesOnHole } from './handicap';
import type { PlayerCard } from './strokePlay';
import type { TeeInfo } from './types';

export type NassauSegment = 'front' | 'back' | 'overall';
const SEGMENTS: { seg: NassauSegment; from: number; to: number }[] = [
  { seg: 'front', from: 1, to: 9 },
  { seg: 'back', from: 10, to: 18 },
  { seg: 'overall', from: 1, to: 18 },
];

export type NassauBet = {
  segment: NassauSegment;
  /** 0 for the main bet; 1, 2… for presses within the segment, in the order they started. */
  press: number;
  /** First hole played of this bet (a press starts on the hole after the one that put a side 2 down). */
  from: number;
  /** Holes the first player is up (negative: the second player is up). */
  up: number;
  /** Holes left to play in the bet. */
  left: number;
  /** Every hole is played (or the round is final): +1 the first player won, -1 the second, 0 halved. Else null. */
  result: 1 | -1 | 0 | null;
};

export type NassauMatch = {
  a: string;
  b: string;
  bets: NassauBet[];
  /** Bets won by the first player minus bets won by the second, for decided bets. */
  units: number;
  /** units × amount, in cents: positive, the second player owes the first. */
  amount: number;
};

/** Per-hole scores to compare: gross, or net with the lower handicap playing off scratch (strokes = the difference). */
function holeScores(a: PlayerCard, b: PlayerCard, tee: TeeInfo, mode: 'gross' | 'net'): Map<number, [number | null, number | null]> {
  const n = tee.holes.length;
  const diff = Math.abs(a.playing - b.playing);
  const aGets = a.playing > b.playing;
  const out = new Map<number, [number | null, number | null]>();
  for (const h of tee.holes) {
    let ga = a.gross[h.number - 1] ?? null;
    let gb = b.gross[h.number - 1] ?? null;
    if (mode === 'net' && diff > 0) {
      const s = strokesOnHole(diff, h.strokeIndex, n);
      if (aGets && ga !== null) ga = netScore(ga, s);
      if (!aGets && gb !== null) gb = netScore(gb, s);
    }
    out.set(h.number, [ga, gb]);
  }
  return out;
}

/**
 * A classic Nassau between two players: front 9, back 9 and overall 18 are each one bet of `amountCents`, played
 * hole by hole like match play (low score wins the hole). Automatic presses: when a bet first reaches 2 down, a new
 * bet starts on the next hole and runs to the end of the same segment (a press can be pressed in turn). Until the
 * round is final, scoring stops at the first hole either player has not scored; once final, unplayed holes are
 * skipped and every bet is settled where it stands. Rain-shortened rounds: only `holesCounted` count, and a segment
 * with none of them is dropped. `startHole`: the hole the group teed off on (shotgun start). Holes, and so presses,
 * are taken in the order played; front and back are still holes 1–9 and 10–18.
 */
export function nassauMatch(
  a: PlayerCard,
  b: PlayerCard,
  tee: TeeInfo,
  mode: 'gross' | 'net',
  amountCents: number,
  final: boolean,
  holesCounted?: number[] | null,
  startHole = 1,
): NassauMatch {
  const keep = holesCounted && holesCounted.length ? new Set(holesCounted) : null;
  const numbers = tee.holes.map((h) => h.number).sort((x, y) => x - y);
  const first = Math.max(0, numbers.indexOf(startHole));
  // The holes that count, in the order this group plays them.
  const order = [...numbers.slice(first), ...numbers.slice(0, first)].filter((h) => !keep || keep.has(h));
  const holesOf = (s: { from: number; to: number }) => order.filter((h) => h >= s.from && h <= s.to);
  const scores = holeScores(a, b, tee, mode);
  type Live = NassauBet & { holes: number[]; pressed: boolean; played: number };
  const bets: Live[] = [];
  const segs = SEGMENTS.filter((s) => holesOf(s).length > 0);
  // A 9-hole tee: the "overall" bet would repeat the front, so keep only one bet.
  const nineOnly = !segs.some((s) => s.seg === 'back');
  for (const s of segs) {
    if (nineOnly && s.seg === 'overall') continue;
    const holes = holesOf(s);
    bets.push({ segment: s.seg, press: 0, from: holes[0]!, holes, up: 0, left: 0, result: null, pressed: false, played: 0 });
  }
  let stopped = false;
  for (const h of order) {
    const [sa, sb] = scores.get(h) ?? [null, null];
    if (sa === null || sb === null) {
      if (!final) stopped = true;
      if (stopped) break;
      continue;
    }
    const win = sa < sb ? 1 : sa > sb ? -1 : 0;
    for (const bet of [...bets]) {
      const at = bet.holes.indexOf(h);
      if (at < 0) continue;
      bet.up += win;
      bet.played++;
      if (!bet.pressed && Math.abs(bet.up) === 2) {
        const holes = bet.holes.slice(at + 1);
        if (holes.length > 0) {
          bet.pressed = true;
          const press = bets.filter((x) => x.segment === bet.segment).length;
          bets.push({ segment: bet.segment, press, from: holes[0]!, holes, up: 0, left: 0, result: null, pressed: false, played: 0 });
        }
      }
    }
  }
  let units = 0;
  const out: NassauBet[] = bets.map((bet) => {
    const left = final ? 0 : bet.holes.length - bet.played;
    const done = final || left === 0;
    const result = done ? ((Math.sign(bet.up) as 1 | -1 | 0) || 0) : null;
    if (result) units += result;
    return { segment: bet.segment, press: bet.press, from: bet.from, up: bet.up, left, result };
  });
  out.sort((x, y) => SEGMENTS.findIndex((s) => s.seg === x.segment) - SEGMENTS.findIndex((s) => s.seg === y.segment) || x.press - y.press);
  return { a: a.playerId, b: b.playerId, bets: out, units, amount: units * Math.max(0, amountCents) };
}

export type NassauPoolSegment = {
  segment: NassauSegment;
  /** Low total (gross or net) among those who finished the segment; null while waiting or if nobody did. */
  low: number | null;
  /** Players tied at the low (they split the segment's share). Empty while waiting. */
  winners: string[];
  /** This segment's share of the pot, in cents. */
  share: number;
  /** Each winner's cut, in cents (rounded down). */
  each: number;
  waiting: boolean;
};

export type NassauPool = { pot: number; segments: NassauPoolSegment[] };

/**
 * A Nassau pool across the whole game: the pot (buy-in × players) is split equally between the front 9, back 9 and
 * overall 18; the low total for each wins its share (ties split it). Net uses each player's full playing handicap.
 * A segment waits until everyone in the game has finished it, unless the round is final (then: among those who did).
 */
export function nassauPool(
  cards: PlayerCard[],
  tee: TeeInfo,
  mode: 'gross' | 'net',
  buyInCents: number,
  final: boolean,
  holesCounted?: number[] | null,
): NassauPool {
  const keep = holesCounted && holesCounted.length ? new Set(holesCounted) : null;
  const n = tee.holes.length;
  const holesIn = (from: number, to: number) => tee.holes.filter((h) => h.number >= from && h.number <= to && (!keep || keep.has(h.number)));
  let segs = SEGMENTS.filter((s) => holesIn(s.from, s.to).length > 0);
  if (!segs.some((s) => s.seg === 'back')) segs = segs.filter((s) => s.seg !== 'overall');
  const pot = Math.max(0, buyInCents) * cards.length;
  const share = segs.length ? Math.floor(pot / segs.length) : 0;
  const segments: NassauPoolSegment[] = segs.map((s) => {
    const hs = holesIn(s.from, s.to);
    const totals: { playerId: string; total: number }[] = [];
    let missing = false;
    for (const c of cards) {
      let t = 0;
      let ok = true;
      for (const h of hs) {
        const g = c.gross[h.number - 1];
        if (g === null || g === undefined) { ok = false; break; }
        t += mode === 'net' ? netScore(g, strokesOnHole(c.playing, h.strokeIndex, n)) : g;
      }
      if (ok) totals.push({ playerId: c.playerId, total: t });
      else missing = true;
    }
    if ((missing && !final) || totals.length === 0 || cards.length === 0) {
      return { segment: s.seg, low: null, winners: [], share, each: 0, waiting: !final && cards.length > 0 };
    }
    const low = Math.min(...totals.map((t) => t.total));
    const winners = totals.filter((t) => t.total === low).map((t) => t.playerId);
    return { segment: s.seg, low, winners, share, each: Math.floor(share / winners.length), waiting: false };
  });
  return { pot, segments };
}

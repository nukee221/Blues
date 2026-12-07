/** Wolf (Batch 7 step 4): 3 to 5 players take turns as the wolf in a set order. On each hole the wolf picks a partner
 * after the tee shots, goes lone wolf (points ×2) or, if the group allows it, blind wolf before anyone hits (×3).
 * Best ball of each side wins the hole; each player on the losing side pays each player on the winning side that many
 * points (a halved hole pays nothing). Optional: on the last two holes the player in last place is the wolf. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';

export type WolfPick = string | 'lone' | 'blind';
export type WolfSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  order: string[];
  blind: boolean;
  lastPlaceWolf: boolean;
  counts: 'net' | 'gross';
  strokes: Record<string, number>;
  /** By hole number. */
  picks: Record<string, WolfPick>;
};

export type WolfHole = {
  hole: number;
  wolf: string;
  pick: WolfPick | null;
  /** won/lost from the wolf's side; open while a score or the pick is missing. */
  result: 'won' | 'lost' | 'halved' | 'open';
  points: Record<string, number>;
};

export function wolfBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: WolfSettings) {
  const order = s.order.filter((id) => players.some((p) => p.id === id));
  const totals: Record<string, number> = Object.fromEntries(order.map((id) => [id, 0]));
  const net = (id: string, i: number): number | null => {
    const g = scores[id]?.[i];
    if (g == null) return null;
    const hcp = s.counts === 'net' ? (s.strokes[id] ?? 0) : 0;
    return g - (hcp ? strokesOn(hcp, rankIn(holes, holes[i]!.strokeIndex), holes.length) : 0);
  };
  const out: WolfHole[] = holes.map((h, i) => {
    let wolf = order[i % order.length]!;
    if (s.lastPlaceWolf && i >= holes.length - 2) {
      const low = Math.min(...order.map((id) => totals[id]!));
      const last = order.filter((id) => totals[id] === low);
      if (last.length === 1) wolf = last[0]!;
    }
    const pick = s.picks[String(h.number)] ?? null;
    const zero = Object.fromEntries(order.map((id) => [id, 0]));
    const valid = pick === 'lone' || (pick === 'blind' && s.blind) || (pick !== null && pick !== wolf && order.includes(pick));
    const sc = order.map((id) => net(id, i));
    if (order.length < 3 || !valid || sc.some((x) => x === null)) return { hole: h.number, wolf, pick, result: 'open', points: zero };
    const side = pick === 'lone' || pick === 'blind' ? [wolf] : [wolf, pick!];
    const others = order.filter((id) => !side.includes(id));
    const best = (ids: string[]) => Math.min(...ids.map((id) => net(id, i)!));
    const a = best(side);
    const b = best(others);
    const mult = pick === 'blind' ? 3 : pick === 'lone' ? 2 : 1;
    const points = { ...zero };
    if (a !== b) {
      const [win, lose] = a < b ? [side, others] : [others, side];
      for (const w of win) points[w] = mult * lose.length;
      for (const l of lose) points[l] = -mult * win.length;
      for (const id of order) totals[id] = totals[id]! + points[id]!;
    }
    return { hole: h.number, wolf, pick, result: a === b ? 'halved' : a < b ? 'won' : 'lost', points };
  });
  return { holes: out, totals, order };
}

export function shuffled<T>(xs: T[], rand: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

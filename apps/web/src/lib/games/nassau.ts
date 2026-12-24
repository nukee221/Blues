/** Nassau (Batch 7 step 4): three bets between every pair of players (front nine, back nine, all 18), match play or
 * stroke play, net or gross. With presses on, a new bet starts on the next hole whenever someone goes 2 down in the
 * latest bet on a nine (to the end of that nine). `holes` are in the order played, so off the 10th tee the back nine
 * is the first bet. Each bet is worth the stake; a halved bet pays nothing. 18 holes only. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';

export type NassauSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  format: 'match' | 'stroke';
  counts: 'net' | 'gross';
  presses: boolean;
  strokes: Record<string, number>;
};

export type NassauBet = {
  name: 'Front' | 'Back' | 'Total' | 'Press';
  /** Holes covered, by hole number (inclusive). */
  from: number;
  to: number;
  /** From a's side: holes up (match) or strokes ahead (stroke). */
  status: number;
  thru: number;
  done: boolean;
};

export type NassauPair = { a: string; b: string; bets: NassauBet[] };

export function nassauBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: NassauSettings): NassauPair[] {
  if (holes.length !== 18) return [];
  const net = (id: string, i: number): number | null => {
    const g = scores[id]?.[i];
    if (g == null) return null;
    const hcp = s.counts === 'net' ? (s.strokes[id] ?? 0) : 0;
    return g - (hcp ? strokesOn(hcp, rankIn(holes, holes[i]!.strokeIndex), 18) : 0);
  };
  const pairs: NassauPair[] = [];
  for (let x = 0; x < players.length; x++) {
    for (let y = x + 1; y < players.length; y++) {
      const a = players[x]!.id;
      const b = players[y]!.id;
      const mk = (name: NassauBet['name'], fromI: number, toI: number) => ({ name, fromI, toI, status: 0, thru: 0, pressed: false });
      const nineAt = (i: number) => (holes[i]!.number >= 10 ? 'Back' as const : 'Front' as const);
      const nines = [[mk(nineAt(0), 0, 8)], [mk(nineAt(9), 9, 17)]];
      const total = mk('Total', 0, 17);
      for (let i = 0; i < 18; i++) {
        const sa = net(a, i);
        const sb = net(b, i);
        if (sa === null || sb === null) break;
        const delta = s.format === 'match' ? Math.sign(sb - sa) : sb - sa;
        const nine = nines[i < 9 ? 0 : 1]!;
        for (const bet of [...nine, total]) {
          if (i < bet.fromI || i > bet.toI) continue;
          bet.status += delta;
          bet.thru++;
        }
        const last = nine[nine.length - 1]!;
        const end = i < 9 ? 8 : 17;
        if (s.presses && !last.pressed && Math.abs(last.status) >= 2 && i < end) {
          last.pressed = true;
          nine.push(mk('Press', i + 1, end));
        }
      }
      const out = (bet: ReturnType<typeof mk>): NassauBet => ({
        name: bet.name, from: holes[bet.fromI]!.number, to: holes[bet.toI]!.number, status: bet.status, thru: bet.thru, done: bet.thru === bet.toI - bet.fromI + 1,
      });
      pairs.push({ a, b, bets: [...nines[0]!.map(out), ...nines[1]!.map(out), out(total)] });
    }
  }
  return pairs;
}

/** Bets won per player (a bet that is ahead counts "so far"), and money: each bet won is the stake from the other player. */
export function settleNassau(pairs: NassauPair[], players: string[], stakeCents: number) {
  const won: Record<string, number> = Object.fromEntries(players.map((p) => [p, 0]));
  const cents: Record<string, number> = Object.fromEntries(players.map((p) => [p, 0]));
  for (const p of pairs) {
    for (const bet of p.bets) {
      if (bet.status === 0) continue;
      const [w, l] = bet.status > 0 ? [p.a, p.b] : [p.b, p.a];
      won[w] = won[w]! + 1;
      cents[w] = cents[w]! + stakeCents;
      cents[l] = cents[l]! - stakeCents;
    }
  }
  return { won, cents };
}

/** "2 up", "All square", "3 strokes"; from the leader's side. */
export function betText(status: number, format: NassauSettings['format']): string {
  if (status === 0) return 'All square';
  const n = Math.abs(status);
  return format === 'match' ? `${n} up` : `${n} stroke${n === 1 ? '' : 's'}`;
}

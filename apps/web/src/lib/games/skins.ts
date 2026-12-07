/** Skins (Batch 7 step 4): the lowest score on a hole, alone, wins it. Ties carry over or are lost (the group's choice
 * at setup); net or gross; money as a set amount a skin or a pot split by skins won (or points only). */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';
import { settlePoints } from '@/lib/games/settle';

export type SkinsSettings = import('@/lib/handicapAllowance').Allowance & {
  /** Full course handicaps when a percent or off the low man is used; strokes holds what's played. */
  fullStrokes?: Record<string, number>;
  counts: 'net' | 'gross';
  carryover: boolean;
  /** per_skin: stake is paid to the winner by each other player per skin; pot: stake is each player's buy-in. */
  money: 'per_skin' | 'pot';
  strokes: Record<string, number>;
};

export type SkinsHole = { hole: number; winner: string | null; skins: number; result: 'won' | 'carried' | 'lost' | 'open' };
export type SkinsResult = { holes: SkinsHole[]; won: Record<string, number>; carried: number; total: number };

export function skinsBoard(holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, s: SkinsSettings): SkinsResult {
  const won: Record<string, number> = Object.fromEntries(players.map((p) => [p.id, 0]));
  const out: SkinsHole[] = [];
  let carry = 0;
  let open = false;
  holes.forEach((h, i) => {
    const all = players.map((p) => {
      const g = scores[p.id]?.[i];
      if (g == null) return null;
      const hcp = s.counts === 'net' ? (s.strokes[p.id] ?? 0) : 0;
      return { id: p.id, score: g - (hcp ? strokesOn(hcp, rankIn(holes, h.strokeIndex), holes.length) : 0) };
    });
    // A hole is decided once everyone has a score, and only after every hole before it (carries go in order).
    if (open || players.length < 2 || all.some((x) => x === null)) {
      open = true;
      out.push({ hole: h.number, winner: null, skins: 0, result: 'open' });
      return;
    }
    const sc = all as { id: string; score: number }[];
    const low = Math.min(...sc.map((x) => x.score));
    const at = sc.filter((x) => x.score === low);
    const value = 1 + carry;
    if (at.length === 1) {
      won[at[0]!.id] = won[at[0]!.id]! + value;
      out.push({ hole: h.number, winner: at[0]!.id, skins: value, result: 'won' });
      carry = 0;
    } else if (s.carryover) {
      carry = value;
      out.push({ hole: h.number, winner: null, skins: value, result: 'carried' });
    } else {
      out.push({ hole: h.number, winner: null, skins: 1, result: 'lost' });
    }
  });
  const total = Object.values(won).reduce((a, b) => a + b, 0);
  return { holes: out, won, carried: carry, total };
}

/** Each player's money (cents): a set amount a skin from every other player, or a pot of buy-ins split by skins won. */
export function settleSkins(won: Record<string, number>, money: SkinsSettings['money'], stakeCents: number): Record<string, number> {
  if (money === 'per_skin') return settlePoints(won, stakeCents);
  const ids = Object.keys(won);
  const total = ids.reduce((a, id) => a + won[id]!, 0);
  if (total === 0) return Object.fromEntries(ids.map((id) => [id, 0]));
  const pot = stakeCents * ids.length;
  // Largest remainder, so the shares add up to the pot to the cent.
  const raw = ids.map((id) => ({ id, exact: (pot * won[id]!) / total }));
  const share = Object.fromEntries(raw.map((r) => [r.id, Math.floor(r.exact)]));
  let left = pot - Object.values(share).reduce((a, b) => a + b, 0);
  for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1) || a.id.localeCompare(b.id))) {
    if (left <= 0) break;
    share[r.id] = share[r.id]! + 1;
    left--;
  }
  return Object.fromEntries(ids.map((id) => [id, share[id]! - stakeCents]));
}

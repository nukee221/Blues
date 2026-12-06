import type { Placing } from './types';

export type CalcuttaLot = { playerId: string; priceCents: number; halfBack: boolean };
export type CalcuttaCut = { name: string; pct: number };
export type CalcuttaPayout = {
  playerId: string;
  position: number;
  tied: boolean;
  /** The player's winnings, in cents (to the buyer, or half and half with a buy-back). */
  amount: number;
  /** Not bought by anyone: nobody collects this share (the commissioner decides). */
  unsold: boolean;
};
export type CalcuttaResult = {
  pot: number;
  cuts: { name: string; pct: number; amount: number }[];
  /** The pot after the cuts. */
  purse: number;
  /** Players who finished in the paid places, best first; empty until placings are known. */
  payouts: CalcuttaPayout[];
};

/**
 * A Calcutta: the pot is every winning bid added up; the cuts come off the top; the rest (the purse) pays the
 * places by percentage. Players tied for a place share the percentages of the places they cover (two tied for 2nd
 * split 2nd + 3rd). Amounts are rounded down to the cent.
 */
export function calcuttaResult(lots: CalcuttaLot[], cuts: CalcuttaCut[], places: number[], placings: Placing[] | null): CalcuttaResult {
  const pot = lots.reduce((s, l) => s + Math.max(0, l.priceCents), 0);
  const cutRows = cuts.map((c) => ({ name: c.name, pct: c.pct, amount: Math.floor((pot * c.pct) / 100) }));
  const purse = pot - cutRows.reduce((s, c) => s + c.amount, 0);
  const sold = new Set(lots.map((l) => l.playerId));
  const payouts: CalcuttaPayout[] = [];
  if (placings) {
    const byPos = new Map<number, Placing[]>();
    for (const p of placings) byPos.set(p.position, [...(byPos.get(p.position) ?? []), p]);
    for (const [pos, ps] of [...byPos.entries()].sort((a, b) => a[0] - b[0])) {
      if (pos > places.length) break;
      let pct = 0;
      for (let k = pos; k < pos + ps.length; k++) pct += places[k - 1] ?? 0;
      const each = Math.floor((purse * pct) / 100 / ps.length);
      for (const p of ps) payouts.push({ playerId: p.playerId, position: pos, tied: ps.length > 1, amount: each, unsold: !sold.has(p.playerId) });
    }
  }
  return { pot, cuts: cutRows, purse, payouts };
}

/** A half buy-back: what the player pays the buyer (half the price, rounded up) and how winnings split. */
export function halfBack(priceCents: number, amountCents: number): { playerPays: number; buyerGets: number; playerGets: number } {
  const playerGets = Math.floor(amountCents / 2);
  return { playerPays: Math.ceil(priceCents / 2), buyerGets: amountCents - playerGets, playerGets };
}

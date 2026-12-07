/** Settle up (Batch 7 step 4), shared by the games: points always; money when the group set a stake. */

/** Points games: every pair settles the difference, so each player wins (n × theirs − everyone's total) × stake. */
export function settlePoints(points: Record<string, number>, stakeCents: number): Record<string, number> {
  const ids = Object.keys(points);
  const total = ids.reduce((s, id) => s + points[id]!, 0);
  return Object.fromEntries(ids.map((id) => [id, (ids.length * points[id]! - total) * stakeCents]));
}

export type Payment = { from: string; to: string; cents: number };

/** Who pays whom, in as few payments as it takes: the biggest loser pays the biggest winner first. */
export function payments(balances: Record<string, number>): Payment[] {
  const owe = Object.entries(balances).filter(([, c]) => c < 0).map(([id, c]) => ({ id, c: -c })).sort((a, b) => b.c - a.c || a.id.localeCompare(b.id));
  const get = Object.entries(balances).filter(([, c]) => c > 0).map(([id, c]) => ({ id, c })).sort((a, b) => b.c - a.c || a.id.localeCompare(b.id));
  const out: Payment[] = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const c = Math.min(owe[i]!.c, get[j]!.c);
    if (c > 0) out.push({ from: owe[i]!.id, to: get[j]!.id, cents: c });
    owe[i]!.c = owe[i]!.c - c;
    get[j]!.c = get[j]!.c - c;
    if (owe[i]!.c === 0) i++;
    if (get[j]!.c === 0) j++;
  }
  return out;
}

export const money = (cents: number) => `$${(Math.abs(cents) / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

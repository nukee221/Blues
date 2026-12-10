/**
 * Settle up (Stephen, 2026-12-10): every money game in an everyday round added together, then the fewest payments,
 * with links that open Venmo or Cash App for the right person and amount. Pure (tested). No money goes through the app.
 */
import { payments, type Payment } from '@/lib/games/settle';

/** Each game's balances (cents per round player; + wins, − owes), added up. */
export function netBalances(games: Record<string, Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of Object.values(games)) for (const [id, c] of Object.entries(b)) out[id] = (out[id] ?? 0) + c;
  return out;
}

export const settle = (games: Record<string, Record<string, number>>): Payment[] => payments(netBalances(games));

/** "@stephen-b" or "venmo.com/stephen-b" → "stephen-b"; null when it can't be a Venmo username. */
export function cleanVenmo(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().replace(/^https?:\/\/(www\.)?venmo\.com\/(u\/)?/i, '').replace(/^@/, '').replace(/\/.*$/, '');
  return /^[A-Za-z0-9_-]{5,30}$/.test(v) ? v : null;
}

/** "$StephenB" or "cash.app/$StephenB" → "StephenB"; null when it can't be a $cashtag. */
export function cleanCashApp(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().replace(/^https?:\/\/(www\.)?cash\.app\//i, '').replace(/^\$/, '').replace(/\/.*$/, '');
  return /^[A-Za-z][A-Za-z0-9_]{0,19}$/.test(v) ? v : null;
}

const amount = (cents: number) => (cents / 100).toFixed(2);

/** Opens Venmo (the app on a phone) on a payment to `handle`, with the amount and note filled in. */
export const venmoLink = (handle: string, cents: number, note: string) =>
  `https://venmo.com/${encodeURIComponent(handle)}?txn=pay&amount=${amount(cents)}&note=${encodeURIComponent(note)}`;

/** Opens Cash App on a payment to the cashtag for the amount. */
export const cashAppLink = (tag: string, cents: number) => `https://cash.app/${'$'}${encodeURIComponent(tag)}/${amount(cents)}`;

/** The payment note: "Golf at Cherokee: Skins + Nassau". */
export const payNote = (course: string, games: string[]) => `Golf at ${course}${games.length ? `: ${games.join(' + ')}` : ''}`;

/** Handicap percent for everyday games: each player gets this share of their course handicap, rounded,
 *  and with "off the low man" the lowest player plays off 0 and everyone else gets the difference. */
export type Allowance = { percent?: number; offLow?: boolean };

export const clampPercent = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 100)));

export function playStrokes(full: Record<string, number>, percent = 100, offLow = false): Record<string, number> {
  const pct = clampPercent(percent);
  const scaled = Object.fromEntries(Object.entries(full).map(([id, h]) => [id, Math.round((h * pct) / 100) + 0]));
  if (!offLow) return scaled;
  const vals = Object.values(scaled);
  if (!vals.length) return scaled;
  const low = Math.min(...vals);
  return Object.fromEntries(Object.entries(scaled).map(([id, h]) => [id, h - low]));
}

/** "net", or "net at 80%, off the low man". */
export function netText(s: Allowance): string {
  const pct = s.percent ?? 100;
  const parts = [pct !== 100 ? `at ${pct}%` : '', s.offLow ? 'off the low man' : ''].filter(Boolean);
  return parts.length ? `net ${parts.join(', ')}` : 'net';
}

export const NetText = (s: Allowance) => { const t = netText(s); return t[0]!.toUpperCase() + t.slice(1); };

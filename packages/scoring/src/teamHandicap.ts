/**
 * A team's handicap for formats with one ball per team (scramble, alternate shot), from the players'
 * playing handicaps. Chosen per event by the commissioner:
 * - 'low_high': pct1 % of the lower handicap + pct2 % of the higher (scramble: 35 / 15)
 * - 'average':  the average × pct1 %
 * - 'combined': the sum × pct1 % (alternate shot: 50)
 * - 'gross':    no strokes
 * Rounded to the nearest whole stroke, halves away from zero.
 */
export type TeamHcpMethod = 'low_high' | 'average' | 'combined' | 'gross';
export type TeamHcpRule = { method: TeamHcpMethod; pct1: number; pct2: number };

export const DEFAULT_TEAM_HCP: Record<'scramble' | 'alt_shot', TeamHcpRule> = {
  scramble: { method: 'low_high', pct1: 35, pct2: 15 },
  alt_shot: { method: 'combined', pct1: 50, pct2: 0 },
};

const roundHalfAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n) + 1e-9);

export function teamHandicap(rule: TeamHcpRule, playing: number[]): number {
  if (rule.method === 'gross' || playing.length === 0) return 0;
  const sorted = [...playing].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  let raw: number;
  if (rule.method === 'low_high') raw = (sorted[0]! * rule.pct1) / 100 + (sorted[sorted.length - 1]! * rule.pct2) / 100;
  else if (rule.method === 'average') raw = (sum / sorted.length) * (rule.pct1 / 100);
  else raw = (sum * rule.pct1) / 100;
  return roundHalfAway(raw) || 0;
}

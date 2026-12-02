import { strokesOnHole } from '@hgt/scoring';

/**
 * The maximum score per hole (0046), chosen per event: a fixed number (max 10), or par + N counted gross (double bogey,
 * triple, quad …) or net (par + N + the player's handicap strokes on the hole). Pure: used by the phone scorecard and
 * the server alike.
 */
export type MaxScore = { kind: 'fixed' | 'gross' | 'net'; value: number } | null;

export function maxScoreOf(kind: string | null | undefined, value: number | string | null | undefined): MaxScore {
  if ((kind !== 'fixed' && kind !== 'gross' && kind !== 'net') || value == null) return null;
  const v = Number(value);
  return Number.isFinite(v) && v > 0 ? { kind, value: v } : null;
}

/** The most a player may score on this hole; null = no maximum. Never below 1. */
export function maxOnHole(rule: MaxScore, par: number, strokeIndex: number, playing: number | null, holeCount = 18): number | null {
  if (!rule) return null;
  if (rule.kind === 'fixed') return rule.value;
  const strokes = rule.kind === 'net' && playing != null ? strokesOnHole(playing, strokeIndex, holeCount) : 0;
  return Math.max(1, par + rule.value + strokes);
}

const OVER: Record<number, string> = { 1: 'bogey', 2: 'double bogey', 3: 'triple bogey', 4: 'quadruple bogey' };

/** "Max 10", "Max double bogey", "Max net triple bogey", "Max par + 5". */
export function maxScoreLabel(rule: MaxScore): string | null {
  if (!rule) return null;
  if (rule.kind === 'fixed') return `Max ${rule.value}`;
  return `Max ${rule.kind === 'net' ? 'net ' : ''}${OVER[rule.value] ?? `par + ${rule.value}`}`;
}

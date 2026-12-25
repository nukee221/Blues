import type { TeeInfo } from './types';

export type HandicapBasis = 'index' | 'course';

/** Nearest whole number, a half up (USGA Rule 6.2a): 4.5 is 5 and a plus 2.5 is a plus 2. Never -0. */
export function roundHalfUp(x: number): number {
  return Math.round(x + 1e-9) || 0;
}

/** A course with only 9 holes: players get half their handicap. */
const isNine = (tee: TeeInfo) => tee.holes.length > 0 && tee.holes.length <= 9;

/**
 * Unrounded WHS course handicap: index * slope/113 + (rating - par). On a course with 9 holes (Rule 6.1b): half the index,
 * to a tenth, with the 9-hole rating and par. An 18-hole rating saved there (over 1.5 x par) is halved first.
 */
export function courseHandicapExact(index: number, tee: TeeInfo): number {
  if (!isNine(tee)) return (index * tee.slope) / 113 + (tee.rating - tee.par);
  const rating = tee.rating > tee.par * 1.5 ? tee.rating / 2 : tee.rating;
  return ((roundHalfUp(index * 5) / 10) * tee.slope) / 113 + (rating - tee.par);
}

function playingExact(index: number, tee: TeeInfo, allowancePct: number, basis: HandicapBasis): number {
  const base = basis === 'course' ? courseHandicapExact(index, tee) : isNine(tee) ? index / 2 : index;
  return (base * allowancePct) / 100;
}

export function playingHandicap(
  index: number,
  tee: TeeInfo,
  allowancePct: number,
  basis: HandicapBasis = 'index',
): number {
  return roundHalfUp(playingExact(index, tee, allowancePct, basis));
}

/**
 * A locked-in playing handicap before it was rounded, for a team handicap (rounded once, at the end). Falls back to the
 * locked-in number when the saved index does not give it: typed in, imported, or the event's settings changed since.
 */
export function unroundedPlaying(playing: number, index: number | null, tee: TeeInfo, allowancePct: number, basis: HandicapBasis = 'index'): number {
  if (index === null) return playing;
  const exact = playingExact(index, tee, allowancePct, basis);
  return roundHalfUp(exact) === playing ? exact : playing;
}

export function strokesOnHole(playing: number, strokeIndex: number, holeCount = 18): number {
  const base = Math.trunc(playing / holeCount);
  const r = playing - base * holeCount;
  let strokes = base;
  if (r > 0 && strokeIndex <= r) strokes += 1;
  if (r < 0 && strokeIndex > holeCount + r) strokes -= 1;
  return strokes === 0 ? 0 : strokes;
}

export function netScore(gross: number, strokes: number): number {
  return gross - strokes;
}

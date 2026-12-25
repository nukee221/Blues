import { unroundedPlaying, type HandicapBasis, type TeeInfo } from '@hgt/scoring';

/**
 * Team handicaps (scramble, alternate shot) are worked out each time a page opens. Rounds from this day on round once, at
 * the end (USGA Rule 6.2a); earlier rounds keep each player's rounded number, so a match already played never changes.
 */
export const ROUND_ONCE_FROM = '2027-01-01';

type Round = { play_date: string | null; created_at: string };
type Ev = { allowance_pct: number | null; handicap_basis: HandicapBasis | null };

/** What a player brings to the team's handicap. */
export function teamPlaying(m: { playing: number; index: number | string | null }, round: Round, ev: Ev, tee: TeeInfo): number {
  if ((round.play_date ?? round.created_at) < ROUND_ONCE_FROM) return m.playing;
  return unroundedPlaying(m.playing, m.index === null ? null : Number(m.index), tee, ev.allowance_pct ?? 100, ev.handicap_basis ?? 'index');
}

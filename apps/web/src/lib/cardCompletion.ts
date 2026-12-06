import { ryderSegments, type HoleInfo, type RyderLineup } from '@hgt/scoring';
import { liveMatch, oneBall, teamScorer, type MatchSide } from '@/lib/scorecardView';
import { SG } from '@/lib/signingCodes';

export type CardForCompletion = {
  kind: 'stroke' | 'match';
  /** `withdrawn` players (WD, stroke play-in) are ignored. */
  players: { id: string; name: string; playingHandicap: number; withdrawn?: boolean }[];
  holes: HoleInfo[];
  /** Gross per player: index i < holes.length is holes[i]; extra hole 19 + k at holes.length + k. */
  scores: Record<string, (number | null)[]>;
  startHole: number;
  matchStrokes: 'full' | 'offLow';
  /** Team match card: the two sides (any number of players). */
  sides?: MatchSide[] | null;
  /** Pod match: halved after 18 is a result. */
  allowHalve?: boolean;
  /** Ryder Cup 6-6-6 card: complete once all four segments are decided. */
  ryder?: RyderLineup | null;
};

export type Completion =
  | { complete: true }
  | { complete: false; code: typeof SG.incomplete | typeof SG.allSquare; message: string };

/**
 * Whether a card may be signed. Stroke: every player still in (not withdrawn) has a gross
 * on every tee hole.
 * Match (two players): the match is decided, extra holes included; all square after 18
 * is not complete (play extra holes).
 */
export function cardCompletion(card: CardForCompletion): Completion {
  if (card.ryder) {
    return ryderSegments(card.holes, card.scores, card.ryder).complete
      ? { complete: true }
      : { complete: false, code: SG.incomplete, message: 'Every Ryder Cup match on this card must be decided first' };
  }
  if (card.kind === 'match') {
    if (card.players.length !== 2 && !(card.sides && card.sides.length === 2)) {
      return { complete: false, code: SG.incomplete, message: 'A match card needs exactly two players' };
    }
    const m = liveMatch(card, card.scores);
    if (m && m.state.finished && (m.state.winner === 'A' || m.state.winner === 'B' || (card.allowHalve && m.state.winner === 'halved'))) return { complete: true };
    if (m && m.state.thru >= card.holes.length && m.state.up === 0) {
      return { complete: false, code: SG.allSquare, message: 'Match is all square — play extra holes' };
    }
    return { complete: false, code: SG.incomplete, message: 'The match is not finished yet' };
  }
  // One score per team (member/guest scramble, alternate shot): each team's row must be full.
  const scorers = oneBall(card.sides) ? new Set(card.sides!.map(teamScorer)) : null;
  const active = card.players.filter((p) => !p.withdrawn && (!scorers || scorers.has(p.id)));
  const full =
    active.length > 0 &&
    active.every((p) => card.holes.every((_, i) => card.scores[p.id]?.[i] != null));
  return full
    ? { complete: true }
    : { complete: false, code: SG.incomplete, message: `${scorers ? 'Every team' : 'Every player'} needs a score on all ${card.holes.length} holes` };
}

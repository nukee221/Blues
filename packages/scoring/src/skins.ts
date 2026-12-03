import { netScore, strokesOnHole } from './handicap';
import type { PlayerCard } from './strokePlay';
import type { TeeInfo } from './types';

export type SkinsHole = {
  hole: number;
  /** The one low score's player; null for a tie, a hole still waiting on scores, or one nobody played. */
  winnerId: string | null;
  /** Skins won on this hole (1, or more with carry-overs). */
  skins: number;
  /** The low score (gross or net); null when nobody has played it. */
  low: number | null;
  /** Tied, and carry-overs are on: its skin rolls to the next hole. */
  carried: boolean;
  /** The round is not final and someone in the skins has no score here yet. */
  waiting: boolean;
};

export type SkinsPlayer = { playerId: string; skins: number; amount: number };

export type SkinsResult = {
  holes: SkinsHole[];
  /** Skins won by anyone. */
  skinsWon: number;
  /** Skins still carried after the last hole (not won by anyone). */
  leftover: number;
  /** Buy-in × players, in cents. */
  pot: number;
  /** Pot ÷ skins won, rounded down to the cent. */
  perSkin: number;
  /** Players who won at least one skin: most skins first. */
  players: SkinsPlayer[];
};

/**
 * A round's skins among the players in the game. The single low score on a hole wins it; a tie wins nothing,
 * and with carry-overs on its skin goes to the next hole that someone wins. Until the round is final, a hole
 * waits until everyone in the game has a score on it (carry-overs pass over it meanwhile); once final, it is
 * decided among those who played it. The pot (buy-in × players) is split equally per skin won.
 */
export function skinsResult(
  cards: PlayerCard[],
  tee: TeeInfo,
  mode: 'gross' | 'net',
  carry: boolean,
  buyInCents: number,
  final: boolean,
  /** Rain-shortened round: only these holes count (strokes still allotted over the full tee). */
  holesCounted?: number[] | null,
): SkinsResult {
  const holes: SkinsHole[] = [];
  const won = new Map<string, number>();
  let carrying = 0;
  const keep = holesCounted && holesCounted.length ? new Set(holesCounted) : null;
  const ordered = [...tee.holes].filter((h) => !keep || keep.has(h.number)).sort((a, b) => a.number - b.number);
  for (const h of ordered) {
    const scores: { playerId: string; score: number }[] = [];
    let missing = false;
    for (const c of cards) {
      const g = c.gross[h.number - 1];
      if (g === null || g === undefined) {
        missing = true;
        continue;
      }
      const score = mode === 'net' ? netScore(g, strokesOnHole(c.playing, h.strokeIndex, tee.holes.length)) : g;
      scores.push({ playerId: c.playerId, score });
    }
    const low = scores.length ? Math.min(...scores.map((s) => s.score)) : null;
    const base = { hole: h.number, winnerId: null, skins: 0, low, carried: false, waiting: false };
    if ((missing && !final) || (final && scores.length === 0) || cards.length === 0) {
      holes.push({ ...base, waiting: !final && cards.length > 0 });
      continue;
    }
    const atLow = scores.filter((s) => s.score === low);
    const only = atLow.length === 1 ? atLow[0] : undefined;
    if (only) {
      const skins = 1 + carrying;
      carrying = 0;
      won.set(only.playerId, (won.get(only.playerId) ?? 0) + skins);
      holes.push({ ...base, winnerId: only.playerId, skins });
    } else {
      if (carry) carrying += 1;
      holes.push({ ...base, carried: carry });
    }
  }
  const skinsWon = [...won.values()].reduce((a, b) => a + b, 0);
  const pot = Math.max(0, buyInCents) * cards.length;
  const perSkin = skinsWon > 0 ? Math.floor(pot / skinsWon) : 0;
  const players = [...won.entries()]
    .map(([playerId, skins]) => ({ playerId, skins, amount: skins * perSkin }))
    .sort((a, b) => b.skins - a.skins);
  return { holes, skinsWon, leftover: carrying, pot, perSkin, players };
}

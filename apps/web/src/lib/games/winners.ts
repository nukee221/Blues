/** Who won each game in a finished everyday round (Batch 7 step 5, trophy room): round-player ids. Ties at the top all count. */
import type { HoleInfo } from '@hgt/scoring';
import { stablefordBoard, type StablefordSettings } from '@/lib/games/stableford';
import { skinsBoard, type SkinsSettings } from '@/lib/games/skins';
import { nassauBoard, settleNassau, type NassauSettings } from '@/lib/games/nassau';
import { bestBallBoard, type BestBallSettings } from '@/lib/games/bestBall';
import { scrambleBoard, scrambleWinner, type ScrambleScores, type ScrambleSettings } from '@/lib/games/scramble';
import { wolfBoard, type WolfSettings } from '@/lib/games/wolf';
import { vegasBoard, type VegasSettings } from '@/lib/games/vegas';
import { shambleBoard, shambleMargin, type ShambleSettings } from '@/lib/games/shamble';

export const GAME_NAMES: Record<string, string> = {
  stableford: 'Stableford', skins: 'Skins', nassau: 'Nassau', best_ball: 'Best ball', scramble: 'Scramble', wolf: 'Wolf', vegas: 'Vegas', shamble: 'Shamble',
};

const tops = (vals: Record<string, number>) => {
  const ids = Object.keys(vals);
  if (!ids.length) return [];
  const best = Math.max(...ids.map((id) => vals[id]!));
  return best > 0 ? ids.filter((id) => vals[id] === best) : [];
};

export function gameWinners(
  kind: string, settings: unknown, holes: HoleInfo[], players: { id: string }[], scores: Record<string, (number | null)[]>, scramble?: ScrambleScores,
): string[] {
  switch (kind) {
    case 'stableford': {
      const s = settings as StablefordSettings;
      const lines = stablefordBoard(holes, players, scores, s);
      return tops(Object.fromEntries(lines.map((l) => [l.id, s.counts === 'net' ? l.net : l.gross])));
    }
    case 'skins':
      return tops(skinsBoard(holes, players, scores, settings as SkinsSettings).won);
    case 'nassau':
      return tops(settleNassau(nassauBoard(holes, players, scores, settings as NassauSettings), players.map((p) => p.id), 1).won);
    case 'best_ball': {
      const r = bestBallBoard(holes, players, scores, settings as BestBallSettings);
      return r.thru === 0 ? [] : r.status > 0 ? r.a : r.status < 0 ? r.b : [];
    }
    case 'scramble': {
      const s = settings as ScrambleSettings;
      const w = scrambleWinner(s, scrambleBoard(holes, s, scramble ?? {}));
      return w === null ? [] : s.teams[w]!.members.map((m) => m.key);
    }
    case 'wolf':
      return tops(wolfBoard(holes, players, scores, settings as WolfSettings).totals);
    case 'vegas':
      return tops(vegasBoard(holes, players, scores, settings as VegasSettings).totals);
    case 'shamble': {
      const s = settings as ShambleSettings;
      const r = shambleBoard(holes, players, scores, s);
      const m = shambleMargin(s, r);
      return !m ? [] : (m > 0 ? r.lines[0]! : r.lines[1]!).ids;
    }
    default:
      return [];
  }
}

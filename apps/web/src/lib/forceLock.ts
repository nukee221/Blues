/** Commissioner override (2026-12-08): lock a card without signatures. Pure (tested). */
import type { HoleInfo } from '@hgt/scoring';

export type MissingRow = { playerId: string; name: string; holes: number[] };

/** Players still in (not withdrawn) with holes that have no score. */
export function missingHoles(card: { players: { id: string; name: string; withdrawn?: boolean }[]; holes: HoleInfo[]; scores: Record<string, (number | null)[]> }): MissingRow[] {
  return card.players
    .filter((p) => !p.withdrawn)
    .map((p) => ({ playerId: p.id, name: p.name, holes: card.holes.filter((_, i) => (card.scores[p.id]?.[i] ?? null) === null).map((h) => h.number) }))
    .filter((r) => r.holes.length > 0);
}

/** "holes 16–18" / "holes 3, 7" / "all 18 holes" (shown with "missing" after it, so never "no scores"). */
export function holesText(holes: number[], total: number): string {
  if (holes.length === total) return `all ${total} holes`;
  const runs: string[] = [];
  for (let i = 0; i < holes.length;) {
    let j = i;
    while (j + 1 < holes.length && holes[j + 1] === holes[j]! + 1) j++;
    runs.push(j - i >= 2 ? `${holes[i]}–${holes[j]}` : holes.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return `${holes.length === 1 ? 'hole' : 'holes'} ${runs.join(', ')}`;
}

/** A locked card with fewer than two signatures was locked by the commissioner. */
export const lockedByCommissioner = (locked: boolean, signatures: number) => locked && signatures < 2;

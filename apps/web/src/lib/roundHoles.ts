/**
 * Rain-shortened rounds (0043): rounds.holes_counted lists the hole numbers that count; null = every hole.
 * Uncounted holes are simply left out, so strokes still fall by the 18-hole stroke index (a 10 handicap gets
 * the strokes it would have had on those holes), and a card is finished once every counted hole is in.
 */
export function countedScores<T extends { hole: number }>(scores: T[], holes: number[] | null | undefined): T[] {
  if (!holes || holes.length === 0) return scores;
  const keep = new Set(holes);
  return scores.filter((s) => keep.has(s.hole));
}

/** Holes a card needs to be finished. */
export function holesToFinish(teeHoles: number, holes: number[] | null | undefined): number {
  return holes && holes.length > 0 ? holes.length : teeHoles;
}

/** "holes 1–9", "holes 10–18", or "holes 1–7, 10" for a players-finished set. */
export function holesLabel(holes: number[]): string {
  const h = [...holes].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < h.length; ) {
    let j = i;
    while (j + 1 < h.length && h[j + 1] === h[j]! + 1) j++;
    parts.push(j > i ? `${h[i]}–${h[j]}` : `${h[i]}`);
    i = j + 1;
  }
  return `${h.length === 1 ? 'hole' : 'holes'} ${parts.join(', ')}`;
}

/** The holes every listed player has a score on (the common holes after a storm). */
export function holesEveryoneFinished(players: string[], scores: { player_id: string; hole: number; gross: number | null }[], teeHoles: number[]): number[] {
  if (players.length === 0) return [];
  const has = new Set(scores.filter((s) => s.gross !== null).map((s) => `${s.player_id}:${s.hole}`));
  return teeHoles.filter((h) => players.every((p) => has.has(`${p}:${h}`)));
}

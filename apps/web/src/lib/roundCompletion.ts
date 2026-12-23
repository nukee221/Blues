/**
 * Who is still playing an everyday round, and what is missing (HQ #34, Left early). Pure (tested). Both cards, the
 * server's Finish and the pace all use these, so they can't disagree. A blank never means someone left: only the mark
 * the round's owner made does. Tour events have their own withdrawal rules and don't use this.
 */

/** `leftAfter`: the last hole they finished before leaving; null while playing. */
export type RoundPlayerState = { id: string; name: string; leftAfter: number | null };
export type HoleOf = { id: string; name: string; hole: number };

/** The round's holes in the order they are played: an 18-hole round that starts on 10 goes 10 to 18, then 1 to 9. */
export function playOrder(holes: { number: number }[], startHole: 1 | 10): number[] {
  const order = holes.map((h) => h.number);
  if (startHole !== 10 || order.length !== 18) return order;
  return [...order.filter((h) => h >= 10), ...order.filter((h) => h < 10)];
}

/** True for a hole after the one they left on: they didn't play it. */
export function pastLeft(order: number[], leftAfter: number | null | undefined, hole: number): boolean {
  return leftAfter != null && order.indexOf(hole) > order.indexOf(leftAfter);
}

export type Completion = {
  /** Players still playing. */
  active: string[];
  /** Holes a player still playing has no score on, in playing order. */
  missing: HoleOf[];
  /** Scores past the hole a player left on: kept and shown to the owner, not counted. */
  late: HoleOf[];
  allLeft: boolean;
  canFinish: boolean;
};

/** `scores` in the same order as `holes` (hole numbers); `order` is the playing order. */
export function roundCompletion(p: { holes: number[]; order: number[]; players: RoundPlayerState[]; scores: Record<string, (number | null)[]>; scrambleDone?: boolean }): Completion {
  const at = (id: string, hole: number) => p.scores[id]?.[p.holes.indexOf(hole)] ?? null;
  const playing = p.players.filter((x) => x.leftAfter === null);
  const missing = playing.flatMap((x) => p.order.filter((h) => at(x.id, h) === null).map((hole) => ({ id: x.id, name: x.name, hole })));
  const late = p.players.flatMap((x) => p.order.filter((h) => pastLeft(p.order, x.leftAfter, h) && at(x.id, h) !== null).map((hole) => ({ id: x.id, name: x.name, hole })));
  const allLeft = p.players.length > 0 && !playing.length;
  // "Everyone has a score" is also true of nobody: a round everyone left is ended on purpose, never finished by itself.
  return { active: playing.map((x) => x.id), missing, late, allLeft, canFinish: playing.length > 0 && (!missing.length || !!p.scrambleDone) };
}

/**
 * When each hole was finished: every player still playing has a score on it. Its time is its latest score, a leaver's
 * included on the holes they played. `at`: player's row → hole → when that score came in.
 */
export function holeDoneAt(p: { order: number[]; players: RoundPlayerState[]; at: Record<string, Record<number, string>> }): Record<number, string> {
  const playing = p.players.filter((x) => x.leftAfter === null);
  const out: Record<number, string> = {};
  if (!playing.length) return out;
  for (const h of p.order) {
    if (playing.some((x) => !p.at[x.id]?.[h])) continue;
    out[h] = p.players.filter((x) => !pastLeft(p.order, x.leftAfter, h)).map((x) => p.at[x.id]?.[h]).filter((x): x is string => !!x)
      .reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
  }
  return out;
}

/** A scramble is complete when every team has a score on every hole. */
export const scrambleComplete = (teams: number, holes: number, scores: Record<number, { score: (number | null)[] } | undefined>): boolean =>
  teams > 0 && Array.from({ length: teams }, (_, t) => scores[t]?.score ?? []).every((s) => s.length === holes && s.every((g) => g != null));

/** "7, 13–18": holes in playing order, neighbours joined. */
export function holesText(order: number[], holes: number[]): string {
  const idx = holes.map((h) => order.indexOf(h)).sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const i of idx) {
    const last = runs.at(-1);
    if (last && i === last[1] + 1 && order[i] === order[last[1]]! + 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs.map(([a, b]) => (a === b ? `${order[a]}` : b === a + 1 ? `${order[a]}, ${order[b]}` : `${order[a]}–${order[b]}`)).join(', ');
}

/** One line per player: who, how many holes and which. */
export function byPlayer(order: number[], list: HoleOf[]): { id: string; name: string; holes: number[]; text: string }[] {
  const ids = [...new Set(list.map((x) => x.id))];
  return ids.map((id) => {
    const mine = list.filter((x) => x.id === id);
    const holes = mine.map((x) => x.hole);
    return { id, name: mine[0]!.name, holes, text: holesText(order, holes) };
  });
}

export const GAME_NAMES: Record<string, string> = { stableford: 'Stableford', skins: 'Skins', nassau: 'Nassau', best_ball: 'Best ball', wolf: 'Wolf', vegas: 'Vegas', shamble: 'Shamble', scramble: 'Scramble' };

/** Whether this player is on a scramble team. */
export const inScramble = (settings: unknown, rpId: string): boolean =>
  ((settings as { teams?: { members?: { key: string }[] }[] } | null)?.teams ?? []).some((t) => (t.members ?? []).some((m) => m.key === rpId));

/**
 * The side game this player is in, by name, or null. Every game but the scramble is played by the whole group, whatever
 * its saved strokes list; a scramble has only the players on its teams.
 */
export function gameWith(games: { kind: string; settings: unknown }[], rpId: string): string | null {
  const g = games.find((x) => x.kind !== 'scramble' || inScramble(x.settings, rpId));
  return g ? (GAME_NAMES[g.kind] ?? g.kind) : null;
}

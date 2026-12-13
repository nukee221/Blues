/**
 * Where this phone was on a round, so going back opens on that hole (Stephen, Dec 2026). Browser storage only.
 * Everyday card: the hole number. Tour group card: the score slot (hole number − 1, extra holes after 18).
 */
export const roundHoleKey = (roundId: string) => `hgt_hole_round_${roundId}`;
export const cardHoleKey = (code: string) => `hgt_hole_card_${code}`;

/** "Hole 7" for the round-in-play bar, from what this phone remembers about the round at `href`; null if nothing. */
export function rememberedHole(href: string): number | null {
  try {
    const round = href.match(/^\/rounds\/([0-9a-f-]{36})$/i);
    const card = href.match(/^\/c\/([^/]+)$/);
    const v = round ? window.localStorage.getItem(roundHoleKey(round[1]!)) : card ? window.localStorage.getItem(cardHoleKey(card[1]!)) : null;
    if (v === null) return null;
    const n = Number(v);
    if (!Number.isInteger(n)) return null;
    return round ? n : n + 1;
  } catch {
    return null;
  }
}

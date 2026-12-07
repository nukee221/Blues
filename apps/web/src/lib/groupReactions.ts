/**
 * Wolf across groups (Stephen, 2026-12-07; 0084): pure helpers. Several groups playing wolf at the same course on the
 * same day, sharing a club or the tour, see each other's points and last hole and send reactions.
 */
import type { WolfHole } from '@/lib/games/wolf';

export const REACTION_EMOJI = ['🔥', '👏', '😂', '🐺', '💸'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJI)[number];
export const NEEDLES = ['Lone wolf? Brave.', 'Pay up!', 'Nice hole', 'We see you', 'Is that a 7?'] as const;
export const REACTION_MAX = 60;

/** A reaction is one emoji from the set, or a message of 1–60 characters (a needle is a message). */
export function reactionInput(x: { emoji?: string | null; body?: string | null }): { emoji: ReactionEmoji | null; body: string | null } | null {
  if (x.emoji) return (REACTION_EMOJI as readonly string[]).includes(x.emoji) && !x.body ? { emoji: x.emoji as ReactionEmoji, body: null } : null;
  const body = (x.body ?? '').replace(/\s+/g, ' ').trim();
  return body.length >= 1 && body.length <= REACTION_MAX ? { emoji: null, body } : null;
}

/** "Riley, Sam and Pat": a group by its players. */
export function groupLabel(names: string[]): string {
  if (names.length <= 1) return names[0] ?? 'A group';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What happened on a group's latest finished wolf hole: "Hole 7: Sam lone wolf, won (+3)". */
export function lastHoleText(holes: WolfHole[], nameOf: (id: string) => string): string | null {
  const h = [...holes].reverse().find((x) => x.result !== 'open');
  if (!h) return null;
  const wolf = nameOf(h.wolf);
  const how = h.pick === 'lone' ? `${wolf} lone wolf` : h.pick === 'blind' ? `${wolf} blind wolf` : `${wolf} took ${nameOf(h.pick!)}`;
  const pts = h.points[h.wolf] ?? 0;
  const res = h.result === 'halved' ? 'halved' : `${h.result}${pts ? ` (${pts > 0 ? '+' : ''}${pts})` : ''}`;
  return `Hole ${h.hole}: ${how}, ${res}`;
}

/** Two groups are together when any of their app players share a club, or both have someone on the tour. */
export function groupsLinked(a: { clubs: string[]; onTour: boolean }, b: { clubs: string[]; onTour: boolean }): boolean {
  return (a.onTour && b.onTour) || a.clubs.some((c) => b.clubs.includes(c));
}

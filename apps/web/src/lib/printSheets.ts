import { strokesOnHole } from '@hgt/scoring';

export type PrintPlayer = { id: string; name: string; playing: number | null };
export type PrintGroup = { label: string; teeTime: string | null; startHole: number; code: string | null; players: PrintPlayer[] };
export type CheckInRow = { name: string; group: string; teeTime: string | null; playing: number | null };

/** Strokes each player gets on each hole (index = position in `holes`); 0 for gross or no handicap. */
export function strokeDots(players: PrintPlayer[], holes: { strokeIndex: number }[], gross: boolean): Record<string, number[]> {
  return Object.fromEntries(
    players.map((p) => [p.id, holes.map((h) => (gross || p.playing == null ? 0 : strokesOnHole(p.playing, h.strokeIndex, holes.length)))]),
  );
}

/** Everyone in the round, A–Z by name, with their group and tee time (the check-in list). */
export function checkInList(groups: PrintGroup[]): CheckInRow[] {
  return groups
    .flatMap((g) => g.players.map((p) => ({ name: p.name, group: g.label, teeTime: g.teeTime, playing: p.playing })))
    .sort((a, b) => a.name.localeCompare(b.name));
}

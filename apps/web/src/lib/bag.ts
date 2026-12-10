/** My bag (0088; mini driver, 4 wood, 7 hybrid and chipper 0092): the clubs a player carries, and the club off the tee on each hole. Pure (tested). */

export const CLUBS = [
  { key: 'D', label: 'Driver' }, { key: 'MD', label: 'Mini driver' },
  { key: '3W', label: '3 wood' }, { key: '4W', label: '4 wood' }, { key: '5W', label: '5 wood' }, { key: '7W', label: '7 wood' }, { key: '9W', label: '9 wood' },
  { key: '2H', label: '2 hybrid' }, { key: '3H', label: '3 hybrid' }, { key: '4H', label: '4 hybrid' }, { key: '5H', label: '5 hybrid' }, { key: '6H', label: '6 hybrid' }, { key: '7H', label: '7 hybrid' },
  { key: '2i', label: '2 iron' }, { key: '3i', label: '3 iron' }, { key: '4i', label: '4 iron' }, { key: '5i', label: '5 iron' }, { key: '6i', label: '6 iron' },
  { key: '7i', label: '7 iron' }, { key: '8i', label: '8 iron' }, { key: '9i', label: '9 iron' },
  { key: 'PW', label: 'Pitching wedge' }, { key: 'GW', label: 'Gap wedge' }, { key: 'SW', label: 'Sand wedge' }, { key: 'LW', label: 'Lob wedge' },
  { key: 'Ch', label: 'Chipper' }, { key: 'Pu', label: 'Putter' },
] as const;
export type Club = (typeof CLUBS)[number]['key'];
export const CLUB_KEYS: readonly string[] = CLUBS.map((c) => c.key);
export const isClub = (k: unknown): k is Club => typeof k === 'string' && CLUB_KEYS.includes(k);
export const clubLabel = (k: string) => CLUBS.find((c) => c.key === k)?.label ?? k;

/** A typical bag until the player sets theirs (14 clubs). */
export const DEFAULT_BAG: Club[] = ['D', '3W', '5W', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW', 'Pu'];
export const MAX_CLUBS = 14;
/** Clubs added by 0092 (Stephen, Dec 2026); the database refuses them until it has run. */
export const NEW_92 = ['MD', '4W', '7H', 'Ch'] as const;

/** A saved bag, cleaned: known clubs only, in the standard order, no repeats; the default when unset or empty. */
export function bagOf(saved: unknown): Club[] {
  if (!Array.isArray(saved)) return DEFAULT_BAG;
  const set = new Set(saved.filter(isClub));
  const out = CLUBS.map((c) => c.key).filter((k) => set.has(k));
  return out.length ? out : DEFAULT_BAG;
}

/** Clubs to offer off the tee: the bag without the putter (plus a club already picked that's no longer in the bag). */
export function teeClubs(bag: Club[], picked: string | null = null): Club[] {
  const out: Club[] = bag.filter((k) => k !== 'Pu');
  if (isClub(picked) && !out.includes(picked)) return CLUBS.map((c) => c.key).filter((k) => k === picked || out.includes(k));
  return out;
}

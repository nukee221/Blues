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

/**
 * Club suggestions (0094, Stephen Dec 2026). Usual carry in yards for each club, for a mid handicap; a player's own
 * yards from My bag replace these. Chipper and putter are never suggested from a distance.
 */
const TYPICAL: Partial<Record<Club, number>> = {
  D: 230, MD: 215, '3W': 210, '4W': 200, '5W': 195, '7W': 180, '9W': 170,
  '2H': 200, '3H': 190, '4H': 180, '5H': 170, '6H': 160, '7H': 150,
  '2i': 195, '3i': 185, '4i': 175, '5i': 165, '6i': 155, '7i': 145, '8i': 135, '9i': 125,
  PW: 115, GW: 100, SW: 85, LW: 65,
};
export const NO_YARDS: readonly string[] = ['Ch', 'Pu'];
/** Longer hitters go further: about +10% for single figures, −15% from 29 up. */
const hcpFactor = (index: number | null) => (index === null ? 1 : index <= 5 ? 1.1 : index <= 12 ? 1.05 : index <= 20 ? 1 : index <= 28 ? 0.92 : 0.85);

/**
 * Wedge swings (Stephen, Dec 2026): pitching, gap, sand and lob wedges also have a 10:30 and a 9:00 swing, saved as
 * "SW:1030" and "SW:9" next to the full swing. Until typed, guessed as about 70% and 50% of the full swing.
 */
export const WEDGES: readonly Club[] = ['PW', 'GW', 'SW', 'LW'];
export const SWINGS = [{ key: '1030', label: '10:30', k: 0.7 }, { key: '9', label: '9:00', k: 0.5 }] as const;
export type Swing = (typeof SWINGS)[number]['key'];
export const swingKey = (club: Club, swing: Swing) => `${club}:${swing}`;
export const swingGuess = (full: number, swing: Swing) => Math.round(full * SWINGS.find((x) => x.key === swing)!.k);

/** Yards by key: a club ("7i") or a wedge swing ("SW:1030"). */
export type ClubYards = { yards: Record<string, number>; guessed: boolean };

/** A saved set of yards, cleaned: clubs in the bag (and their wedge swings) only, whole yards 10–400. */
export function cleanYards(saved: unknown, bag: Club[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  const keys = bag.filter((k) => !NO_YARDS.includes(k)).flatMap((k) => [k, ...(WEDGES.includes(k) ? SWINGS.map((w) => swingKey(k, w.key)) : [])]);
  for (const k of keys) {
    const v = Math.round(Number((saved as Record<string, unknown>)[k]));
    if (Number.isFinite(v) && v >= 10 && v <= 400) out[k] = v;
  }
  return out;
}

/** My yards for each club in my bag and each wedge swing: what I typed, the rest guessed (guessed = any guess at all). */
export function clubYards(bag: Club[], saved: unknown, index: number | null): ClubYards {
  const mine = cleanYards(saved, bag);
  const f = hcpFactor(index);
  const yards: Record<string, number> = {};
  let guessed = false;
  for (const k of bag) {
    if (NO_YARDS.includes(k)) continue;
    if (mine[k] !== undefined) yards[k] = mine[k];
    else if (TYPICAL[k] !== undefined) { yards[k] = Math.round(TYPICAL[k]! * f / 5) * 5; guessed = true; }
    if (!WEDGES.includes(k) || yards[k] === undefined) continue;
    for (const w of SWINGS) {
      const sk = swingKey(k, w.key);
      if (mine[sk] !== undefined) yards[sk] = mine[sk];
      else { yards[sk] = swingGuess(yards[k], w.key); guessed = true; }
    }
  }
  return { yards, guessed };
}

export type Suggestion = { clubs: { club: Club; swing: Swing | null; yards: number }[]; note: 'one' | 'between' | 'longer' | 'shorter' } | null;

/**
 * The club for a distance. Within 3 yards of a club: that club. Between two: both, shorter first ("7 iron (150) or
 * 6 iron (160)"). Past the longest club allowed: that club ("longer"); under the shortest: that one ("shorter").
 * Off the tee the driver is allowed; from the fairway it isn't.
 */
export function suggestClub(target: number, cy: ClubYards, teeShot = false): Suggestion {
  const list = Object.entries(cy.yards)
    .map(([k, yards]) => { const [club, swing] = k.split(':') as [Club, Swing | undefined]; return { club, swing: swing ?? null, yards }; })
    .filter((c) => isClub(c.club) && (teeShot || (c.club !== 'D' && c.club !== 'MD')))
    .sort((a, b) => a.yards - b.yards || (a.swing ? 1 : 0) - (b.swing ? 1 : 0));
  if (!list.length || !(target > 0)) return null;
  const near = list.find((c) => Math.abs(c.yards - target) <= 3);
  if (near) return { clubs: [near], note: 'one' };
  const longer = list.find((c) => c.yards > target);
  if (!longer) return { clubs: [list[list.length - 1]!], note: 'longer' };
  const shorter = [...list].reverse().find((c) => c.yards < target);
  if (!shorter) return { clubs: [longer], note: 'shorter' };
  return { clubs: [shorter, longer], note: 'between' };
}

/**
 * Off the tee: on a par 3, the club for the hole's length. On a longer hole, the longest club, unless that runs within
 * 40 yards of the green on a par 4; then the club that leaves about 100 yards.
 */
export function teeSuggestion(holeYards: number, par: number | null, cy: ClubYards): Suggestion {
  if (par === 3) return suggestClub(holeYards, cy, true);
  const longest = Object.values(cy.yards).reduce((m, v) => Math.max(m, v ?? 0), 0);
  if (par === 4 && longest > holeYards - 40) return suggestClub(holeYards - 100, cy, true);
  return suggestClub(longest, cy, true);
}

/** "7 iron (150)", "7 iron (150) or 6 iron (160)", "3 wood (210): longest club". */
export function suggestionText(s: Suggestion): string {
  if (!s) return '';
  const t = s.clubs.map((c) => `${clubLabel(c.club)}${c.swing ? ` ${SWINGS.find((w) => w.key === c.swing)!.label}` : ''} (${c.yards})`).join(' or ');
  return s.note === 'longer' ? `${t}: your longest` : s.note === 'shorter' ? `${t} or less` : t;
}

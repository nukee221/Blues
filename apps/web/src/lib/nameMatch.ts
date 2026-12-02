/** Suggest which roster player a name from another app is (exact, then "First L…", then same last name + first initial). */
export type RosterPlayer = { id: string; name: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

export function suggestPlayer(name: string, roster: RosterPlayer[]): RosterPlayer | null {
  const n = norm(name);
  const exact = roster.filter((p) => norm(p.name) === n);
  if (exact.length === 1) return exact[0]!;
  const [first, ...rest] = n.split(' ');
  const last = rest.join(' ');
  if (!first) return null;
  // "Terry G" -> Terry Gaspich (one player whose first name matches and last name starts with it).
  const prefix = roster.filter((p) => {
    const [pf, ...pr] = norm(p.name).split(' ');
    return pf === first && last !== '' && pr.join(' ').startsWith(last);
  });
  if (prefix.length === 1) return prefix[0]!;
  // "Zachary Gruman" -> Zach Gruman; "Josh Faint" -> Joshua Faint (same last name, one first name starts the other).
  const nick = roster.filter((p) => {
    const [pf, ...pr] = norm(p.name).split(' ');
    return last !== '' && pr.join(' ') === last && !!pf && (pf.startsWith(first) || first.startsWith(pf));
  });
  if (nick.length === 1) return nick[0]!;
  return null;
}

/** One person per name, ignoring capitals and extra spaces (Squabbit lists "Wayne OBannon" and "Wayne Obannon"). */
export const nameKey = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();

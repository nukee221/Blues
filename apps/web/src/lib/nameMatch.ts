/** Suggest which roster player a name from another app is (exact, then "First L…", then same last name + first initial). */
export type RosterPlayer = { id: string; name: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

/** Common first-name forms that are one person (Dave = David, Mike = Michael …). */
const NICKNAMES: string[][] = [
  ['david', 'dave', 'davey'], ['michael', 'mike', 'mikey', 'mick'], ['timothy', 'tim', 'timmy'], ['william', 'will', 'bill', 'billy', 'willie'],
  ['robert', 'rob', 'bob', 'bobby', 'robbie'], ['james', 'jim', 'jimmy', 'jamie'], ['thomas', 'tom', 'tommy'], ['matthew', 'matt'],
  ['christopher', 'chris'], ['nathan', 'nathaniel', 'nate'], ['benjamin', 'ben', 'benny'], ['daniel', 'dan', 'danny'], ['donald', 'don', 'donnie'],
  ['stephen', 'steven', 'steve'], ['richard', 'rich', 'rick', 'ricky', 'dick'], ['anthony', 'tony'], ['andrew', 'andy', 'drew'],
  ['jeffrey', 'jeff', 'geoffrey'], ['gregory', 'greg'], ['kenneth', 'ken', 'kenny'], ['jacob', 'jake'], ['joseph', 'joe', 'joey'],
  ['samuel', 'sam', 'sammy'], ['alexander', 'alex'], ['zachary', 'zach', 'zack'], ['joshua', 'josh'], ['edward', 'ed', 'eddie', 'ted'],
  ['charles', 'charlie', 'chuck'], ['patrick', 'pat'], ['ronald', 'ron', 'ronnie'], ['lawrence', 'larry'], ['terrence', 'terry'],
  ['jonathan', 'jon', 'john', 'johnny'], ['phillip', 'philip', 'phil'], ['raymond', 'ray'], ['gerald', 'jerry'], ['douglas', 'doug'],
];
/** One first name starts the other (Zach / Zachary), or they are forms of one name (Dave / David). */
export function sameFirstName(a: string, b: string): boolean {
  const x = a.toLowerCase(), y = b.toLowerCase();
  if (!x || !y) return false;
  if (x.startsWith(y) || y.startsWith(x)) return true;
  return NICKNAMES.some((g) => g.includes(x) && g.includes(y));
}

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
  // "Zachary Gruman" -> Zach Gruman; "Josh Faint" -> Joshua Faint; "David Edwards" -> Dave Edwards (same last name,
  // and one first name starts the other or both are the same name in the nickname list).
  const nick = roster.filter((p) => {
    const [pf, ...pr] = norm(p.name).split(' ');
    return last !== '' && pr.join(' ') === last && !!pf && sameFirstName(pf, first);
  });
  if (nick.length === 1) return nick[0]!;
  return null;
}

/** One person per name, ignoring capitals and extra spaces (Squabbit lists "Wayne OBannon" and "Wayne Obannon"). */
export const nameKey = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();

/** Branding (Batch 7): the app is Golf Format Club; tour members see their tour's name at the top (the commissioner can
 * rename it), club members their club's, everyone else Golf Format Club. Golf Format Club sits at the bottom of every page. */
export const APP_NAME = 'Golf Format Club';
export const CLUB_COOKIE = 'hgt_club';

/** Split a name so the word "Golf" can be drawn in gold: ["Huntsville ", "Golf", " Tour"]. */
export function splitGolf(name: string): [string, string, string] {
  const m = /\bgolf\b/i.exec(name);
  if (!m) return [name, '', ''];
  return [name.slice(0, m.index), m[0], name.slice(m.index + m[0].length)];
}

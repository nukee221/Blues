/**
 * Screens already restyled in the poster look: they draw straight on the dark background. Every
 * other screen still sits on a light card until it is restyled (roadmap step 13).
 */
const DARK: RegExp[] = [/^\/$/, /^\/login$/, /^\/standings$/, /^\/me$/, /^\/me\/bag$/, /^\/me\/pay$/, /^\/me\/password$/, /^\/me\/password$/, /^\/events$/, /^\/tv\/[^/]+$/, /^\/chat$/, /^\/events\/[^/]+$/, /^\/events\/[^/]+\/tee-sheet$/, /^\/events\/[^/]+\/leaderboard$/, /^\/events\/[^/]+\/bracket$/, /^\/events\/[^/]+\/pods$/, /^\/events\/[^/]+\/draft$/, /^\/events\/[^/]+\/lineups$/, /^\/events\/[^/]+\/ryder$/, /^\/events\/[^/]+\/pace$/, /^\/rounds(\/.*)?$/, /^\/stats$/, /^\/goals$/, /^\/trophies(\/.*)?$/, /^\/clubs(\/.*)?$/, /^\/feed$/, /^\/players\/.+$/, /^\/c$/, /^\/c\/[^/]+$/, /^\/watch(\/.*)?$/, /^\/follow\/[^/]+$/];

export function isDarkPage(path: string): boolean {
  const p = path.split('?')[0]!.replace(/(.)\/$/, '$1') || '/';
  return DARK.some((re) => re.test(p));
}

/**
 * The app's main pages and how to go back (Stephen, 2026-12-07). The bottom tabs are the main pages: they carry no back
 * arrow. Anywhere else the arrow goes to the page you came from, or, when you opened the page straight from a link,
 * to the page above it.
 */
export type IconKey = 'home' | 'events' | 'standings' | 'code' | 'chat' | 'clubs' | 'me' | 'stats';
export type Tab = { href: string; label: string; icon: IconKey };

export const TOUR_TABS: Tab[] = [
  { href: '/events', label: 'Events', icon: 'events' },
  { href: '/standings', label: 'Standings', icon: 'standings' },
  { href: '/c', label: 'Code', icon: 'code' },
  { href: '/chat', label: 'Chat', icon: 'chat' },
  { href: '/me', label: 'Me', icon: 'me' },
];

/** Someone not on the tour roster (signed up on their own): their rounds, stats and profile. */
export const OWN_TABS: Tab[] = [
  { href: '/feed', label: 'Feed', icon: 'home' },
  { href: '/rounds', label: 'Rounds', icon: 'events' },
  { href: '/stats', label: 'Stats', icon: 'stats' },
  { href: '/clubs', label: 'Clubs', icon: 'clubs' },
  { href: '/me', label: 'Me', icon: 'me' },
];

export const tabsFor = (onTour: boolean) => (onTour ? TOUR_TABS : OWN_TABS);

/** A main page: home or one of the person's tabs (exactly; the pages under a tab have a back arrow). */
export const isMainPage = (path: string, onTour: boolean) => path === '/' || tabsFor(onTour).some((t) => t.href === path);

/** Every page in the app (src/app), with [x] for a part of the address that changes. */
const PAGES = [
  '/', '/admin', '/admin/courses', '/admin/courses/[x]', '/admin/courses/[x]/map', '/admin/courses/library', '/admin/events',
  '/admin/events/[x]', '/admin/events/[x]/bracket', '/admin/events/[x]/member-guest', '/admin/events/[x]/pods',
  '/admin/events/[x]/rounds/[x]', '/admin/events/[x]/rounds/[x]/print', '/admin/events/[x]/rounds/[x]/scores',
  '/admin/events/[x]/teams', '/admin/export', '/admin/import', '/admin/pace', '/admin/players', '/c', '/chat', '/clubs',
  '/clubs/[x]', '/enter-code', '/events', '/events/[x]', '/feed', '/goals', '/me', '/me/bag', '/me/pay', '/me/password', '/rounds', '/rounds/[x]', '/rounds/new',
  '/standings', '/standings/[x]', '/stats', '/trophies', '/trophies/board', '/watch', '/watch/[x]', '/players/[x]',
  '/players/[x]/trophies', '/players/[x]/follows',
].map((p) => new RegExp(`^${p.replace(/\[x\]/g, '[^/]+')}$`));

/** Pages whose page above isn't simply the address one level up. */
const ABOVE: [RegExp, string][] = [
  [/^\/admin\/cards\/[^/]+$/, '/admin/events'],
  [/^\/admin\/seasons\/[^/]+\/points$/, '/admin'],
  [/^\/rounds\/new$/, '/'],
  [/^\/players\/[^/]+$/, '/standings'],
  [/^\/me\/pin$/, '/me'],
];

/** The page above this one: one level up, skipping any address that isn't a page; home at the top. */
export function pageAbove(path: string): string {
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
  for (const [re, to] of ABOVE) if (re.test(clean)) return to;
  const parts = clean.split('/').filter(Boolean);
  while (parts.length > 1) {
    parts.pop();
    const up = `/${parts.join('/')}`;
    if (PAGES.some((re) => re.test(up))) return up;
  }
  return '/';
}

/**
 * The pages visited in this tab, newest last, kept so the back arrow knows whether there is a page to go back to.
 * Moving to the page before the last one counts as going back (the phone's own back, too).
 */
export function visit(stack: string[], path: string): string[] {
  if (stack[stack.length - 1] === path) return stack;
  if (stack[stack.length - 2] === path) return stack.slice(0, -1);
  return [...stack, path].slice(-50);
}

/**
 * Paths reachable without a login. `/c` is the group-code scorecard (the code is the
 * credential); `/sw.js` is its offline service worker, fetched by anonymous scorers;
 * `/brand` is the tour artwork (logos), shown on the login page; `/api/cron` is the scheduler (checks CRON_SECRET itself); `/tv` is the TV leaderboard (its token is the key); `/calendar` is the schedule for a phone's calendar (its link is signed); `/follow` is a live everyday round (its token is the key); `/watch` is the spectators' pages (off unless a commissioner switches them on); `/privacy` is the privacy page the app stores link to; `/manifest.webmanifest` is the home-screen name and icon; `/.well-known` holds the files that let links open the phone apps.
 */
export const PUBLIC_PREFIXES = ['/login', '/auth', '/forbidden', '/c', '/sw.js', '/brand', '/api/cron', '/tv', '/calendar', '/follow', '/watch', '/privacy', '/manifest.webmanifest', '/.well-known'];

export function isPublicPath(path: string): boolean {
  return PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

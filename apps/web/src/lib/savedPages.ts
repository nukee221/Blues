/**
 * Delete this phone's saved copies of a player's own pages (sw.js keeps the home screen and everyday rounds), so the
 * next person on this phone can't see them. On log out and on the sign-in page.
 */
export function forgetSavedPages(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return Promise.resolve();
  const mine = (p: string) => p === '/' || p === '/feed' || p.startsWith('/rounds/');
  return caches
    .keys()
    .then((names) =>
      Promise.all(names.filter((n) => n.startsWith('hgt-scorecard-')).map(async (n) => {
        const c = await caches.open(n);
        const keys = await c.keys();
        await Promise.all(keys.filter((r) => mine(new URL(r.url).pathname)).map((r) => c.delete(r)));
      })),
    )
    .then(() => undefined)
    .catch(() => undefined);
}

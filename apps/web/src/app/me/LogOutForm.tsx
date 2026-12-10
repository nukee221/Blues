'use client';

/**
 * Log out. Also drops the offline copies of this player's everyday rounds (sw.js keeps /rounds/<id> so the card opens
 * with no signal), so the next person on this phone can't open them offline.
 */
export default function LogOutForm({ className }: { className: string }) {
  const forget = () => {
    if (!('caches' in window)) return;
    void caches.keys().then((names) =>
      Promise.all(names.filter((n) => n.startsWith('hgt-scorecard-')).map(async (n) => {
        const c = await caches.open(n);
        const keys = await c.keys();
        await Promise.all(keys.filter((r) => new URL(r.url).pathname.startsWith('/rounds/')).map((r) => c.delete(r)));
      })),
    ).catch(() => {});
  };
  return (
    <form action="/auth/signout" method="post" onSubmit={forget}>
      <button type="submit" className={className}>Log out</button>
    </form>
  );
}

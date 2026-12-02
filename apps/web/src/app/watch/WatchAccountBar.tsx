import Link from 'next/link';
import type { SpectatorRow } from '@/lib/spectators';

/** Top of the Watch pages: who is signed in as a spectator, or the way to make an account. */
export default function WatchAccountBar({ spectator }: { spectator: SpectatorRow | null }) {
  return spectator ? (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-navy-800 px-3 py-2 text-sm">
      <span className="min-w-0 truncate text-silver-300">Spectator: <span className="font-semibold text-white">{spectator.name}</span></span>
      <form action="/auth/signout" method="post">
        <input type="hidden" name="next" value="/watch" />
        <button type="submit" className="min-h-[44px] shrink-0 px-2 font-semibold text-gold-400">Sign out</button>
      </form>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-navy-800 px-3 py-2 text-sm">
      <span className="text-silver-300">Keep your stars on every phone</span>
      <Link href="/watch/join" className="inline-flex min-h-[44px] shrink-0 items-center px-2 font-semibold text-gold-400">Spectator account</Link>
    </div>
  );
}

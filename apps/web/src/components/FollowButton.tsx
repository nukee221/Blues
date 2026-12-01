'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { followPlayer, unfollowPlayer } from '@/actions/follows';

/** Follow / Following (tap again to unfollow). `dark`: the poster-style screens. */
export default function FollowButton({ playerId, following, name, dark = false }: { playerId: string; following: boolean; name: string; dark?: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(following);
  const [pending, start] = useTransition();
  const cls = dark
    ? on
      ? 'border-2 border-gold-400 text-gold-400'
      : 'bg-gold-400 text-navy-950'
    : on
      ? 'border-2 border-green-800 text-green-800'
      : 'bg-green-700 text-white';
  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={on}
      aria-label={on ? `Unfollow ${name}` : `Follow ${name}`}
      onClick={() =>
        start(async () => {
          const r = on ? await unfollowPlayer(playerId) : await followPlayer(playerId);
          if (r.ok) {
            setOn(!on);
            router.refresh();
          }
        })
      }
      className={`inline-flex min-h-[44px] min-w-[96px] items-center justify-center rounded-lg px-3 font-label text-sm font-semibold uppercase tracking-wider disabled:opacity-50 ${cls}`}
    >
      {on ? 'Following' : 'Follow'}
    </button>
  );
}

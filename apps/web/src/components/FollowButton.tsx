'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { followPlayer, unfollowPlayer } from '@/actions/follows';
import { useT } from '@/components/LangProvider';

/** Follow / Following (tap again to unfollow). `dark`: the poster-style screens. */
export default function FollowButton({ playerId, following, name, dark = false }: { playerId: string; following: boolean; name: string; dark?: boolean }) {
  const router = useRouter();
  const t = useT();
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
      aria-label={on ? t('Unfollow {name}', { name }) : t('Follow {name}', { name })}
      onClick={() =>
        {
          // Changes at once (Stephen, Dec 2026); back if it couldn't be saved.
          const was = on;
          setOn(!was);
          start(async () => {
            const r = await (was ? unfollowPlayer(playerId) : followPlayer(playerId)).catch(() => null);
            if (r?.ok) router.refresh();
            else setOn(was);
          });
        }
      }
      className={`inline-flex min-h-[44px] min-w-[96px] items-center justify-center rounded-lg px-3 font-label text-sm font-semibold uppercase tracking-wider ${cls}`}
    >
      {t(on ? 'Following' : 'Follow')}
    </button>
  );
}

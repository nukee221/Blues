'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { removeSpectator } from '@/actions/watch';

/** Admin home: spectator accounts, newest first, with Remove. */
export default function SpectatorList({ spectators }: { spectators: { id: string; name: string; email: string; follows: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const remove = (id: string, name: string) => {
    if (!window.confirm(`Remove ${name}'s spectator account?`)) return;
    setError(null);
    start(async () => {
      const r = await removeSpectator(id);
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  };
  return (
    <section className="space-y-2 rounded border p-3" aria-labelledby="spectators-h">
      <h2 id="spectators-h" className="text-lg font-bold">Spectator accounts ({spectators.length})</h2>
      <p className="text-sm text-gray-600">People who signed up on the Watch pages to save the players they follow. They can&rsquo;t play, score or see player pages.</p>
      {spectators.length === 0 ? (
        <p className="text-sm text-gray-600">None yet.</p>
      ) : (
        <ul className="divide-y">
          {spectators.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{s.name}</span>
                <span className="block truncate text-xs text-gray-600">{s.email} · following {s.follows}</span>
              </span>
              <button type="button" disabled={pending} onClick={() => remove(s.id, s.name)} className="min-h-[44px] shrink-0 px-2 font-semibold text-red-700">Remove</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </section>
  );
}

'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setPublicWatch } from '@/actions/watch';

/** Admin home: turn the spectators' pages on or off, and the link to share. */
export default function WatchSwitch({ on, url }: { on: boolean; url: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const flip = () => {
    setError(null);
    start(async () => {
      const r = await setPublicWatch(!on);
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  };
  return (
    <section className="space-y-2 rounded border p-3" aria-labelledby="watch-h">
      <h2 id="watch-h" className="text-lg font-bold">Spectators</h2>
      <p className="text-sm text-gray-600">
        Public pages anyone can open without signing in: live leaderboards, tee sheets and season standings (names, home clubs and handicaps; no photos, no
        contact details). Spectators can star players to follow: on their phone, or saved to a spectator account (name and email) they can make on the Watch pages.
      </p>
      <p className="font-semibold">{on ? 'On: anyone with the link can watch.' : 'Off: the pages say "Not open yet".'}</p>
      {on && (
        <div className="flex flex-wrap items-center gap-2">
          <code data-testid="watch-url" className="break-all rounded bg-gray-100 px-2 py-1 text-sm">{url}</code>
          <button type="button" className="min-h-[44px] rounded border px-3 font-semibold" onClick={() => { void navigator.clipboard?.writeText(url).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      )}
      <button type="button" disabled={pending} onClick={flip} className={`min-h-[44px] rounded px-4 font-semibold disabled:opacity-50 ${on ? 'border text-red-700' : 'bg-green-700 text-white'}`}>
        {on ? 'Turn off' : 'Turn on spectator pages'}
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </section>
  );
}

'use client';
import { useState, useTransition } from 'react';
import { setTvLink } from '@/actions/tv';

/** The event's private TV leaderboard link: make it, copy it, replace it (the old one stops), or turn it off. */
export default function TvLink({ eventId, initialToken, origin }: { eventId: string; initialToken: string | null; origin: string }) {
  const [token, setToken] = useState(initialToken);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const url = token ? `${origin}/tv/${token}` : null;
  const btn = 'min-h-[44px] rounded px-3 font-semibold disabled:opacity-50';
  const run = (on: boolean) =>
    start(async () => {
      const r = await setTvLink(eventId, on);
      if (r.ok) {
        setToken(r.data.token);
        setCopied(false);
      }
    });
  return (
    <section className="space-y-2 rounded border p-3" aria-labelledby="tv-link">
      <h2 id="tv-link" className="text-lg font-semibold">TV leaderboard</h2>
      <p className="text-sm text-gray-600">A private link for a TV or laptop at the club: full screen, no sign-in, scrolls on its own. Anyone with the link can see the leaderboard.</p>
      {url ? (
        <>
          <p className="break-all rounded bg-gray-100 p-2 font-mono text-sm" data-testid="tv-url">{url}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn} bg-green-700 text-white`} onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <a href={url} target="_blank" rel="noreferrer" className={`${btn} inline-flex items-center border-2 border-green-800 text-green-800`}>Open</a>
            <button type="button" disabled={pending} className={`${btn} border`} onClick={() => { if (window.confirm('Make a new link? The old one stops working.')) run(true); }}>New link</button>
            <button type="button" disabled={pending} className={`${btn} text-red-700`} onClick={() => run(false)}>Turn off</button>
          </div>
        </>
      ) : (
        <button type="button" disabled={pending} className={`${btn} bg-green-700 text-white`} onClick={() => run(true)}>Make TV link</button>
      )}
    </section>
  );
}

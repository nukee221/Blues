'use client';
import { useEffect } from 'react';

/**
 * Something broke on a page (Stephen, 2026-12-13: the map crashed to a blank navy screen; Next's own message was dark
 * text on the dark background). A plain white card that says what to do.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto mt-10 max-w-md space-y-3 rounded-lg bg-white p-5 text-navy-950 shadow">
      <h1 className="text-xl font-bold">Something went wrong on this page</h1>
      <p>What you saved before this is kept. Try again, or go back a page.</p>
      {error.digest && <p className="text-sm text-gray-600">Code for Claude: {error.digest}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={reset} className="min-h-[44px] flex-1 rounded bg-green-700 px-3 font-semibold text-white">Try again</button>
        <button type="button" onClick={() => window.history.back()} className="min-h-[44px] flex-1 rounded border border-navy-950 px-3 font-semibold">Go back</button>
      </div>
    </div>
  );
}

'use client';
import { createPortal } from 'react-dom';
import type { FailedScore, QueueState } from '@/lib/scoreQueue';
import { useT } from '@/components/LangProvider';

/**
 * Warnings from the score queue (reviewer, 2026-12-15): scores this phone could not save, and scores the server
 * refused. Both carry a symbol and words, never colour alone. Refused scores stay listed until the golfer taps OK.
 */
export function QueueWarnings({ state, failed: all, names, onDismiss, onUseMine }: {
  state: QueueState | null;
  failed: FailedScore[];
  names: Record<string, string>;
  onDismiss: () => void;
  /** Everyday rounds (HQ #38): send my change again, over the newer one. */
  onUseMine?: (f: FailedScore) => void;
}) {
  const tr = useT();
  const stale = all.filter((f) => f.reason === 'stale');
  const failed = all.filter((f) => f.reason !== 'stale');
  const notOnPhone = state?.notOnPhone ?? 0;
  const unread = state?.unread ?? false;
  return (
    <>
      {unread && typeof document !== 'undefined' && createPortal(
        // HQ #26: shown at once, even with no new score. Nothing is cleared; it retries by itself.
        <p role="alert" data-testid="unread-scores" className="fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 mx-auto max-w-xl rounded-lg border-2 border-white bg-brandred-700 p-3 text-base font-bold text-white shadow-lg">
          ⚠ {tr('This phone could not read scores it saved earlier. Keep this page open: it keeps trying, and finishing or signing waits until they are sent.')}
        </p>,
        document.body,
      )}
      {!unread && notOnPhone > 0 && typeof document !== 'undefined' && createPortal(
        // Pinned to the top of the screen: the card scrolls to the hole, and this must not scroll out of sight.
        <p role="alert" data-testid="not-on-phone" className="fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 mx-auto max-w-xl rounded-lg border-2 border-white bg-brandred-700 p-3 text-base font-bold text-white shadow-lg">
          ⚠ {notOnPhone === 1
            ? tr('This phone could not save 1 score. Keep this page open until it sends.')
            : tr('This phone could not save {n} scores. Keep this page open until they send.', { n: notOnPhone })}
        </p>,
        document.body,
      )}
      {failed.length > 0 && (
        <div role="alert" data-testid="refused-scores" className="rounded-lg border-2 border-brandred-500 bg-brandred-700/30 p-2 text-base font-semibold text-white">
          <p>
            ✕ {failed.length === 1
              ? tr('1 score was refused by the server and not saved. Check the card.')
              : tr('{n} scores were refused by the server and not saved. Check the card.', { n: failed.length })}
          </p>
          <ul className="mt-1 text-sm font-normal">
            {failed.map((f) => (
              <li key={`${f.entry.playerId}-${f.entry.hole}`}>
                {tr('Hole {n}', { n: f.entry.hole })} · {names[f.entry.playerId] ?? '?'}: {f.entry.gross}
              </li>
            ))}
          </ul>
          {stale.length === 0 && <button type="button" onClick={onDismiss} className="mt-2 min-h-[44px] rounded-lg border-2 border-white/40 px-3 text-sm font-semibold">
            {tr('OK, I checked')}
          </button>}
        </div>
      )}
      {stale.length > 0 && (
        // A newer change was saved from another phone first. Nothing is dropped silently: both numbers are shown.
        <div role="alert" data-testid="stale-scores" className="rounded-lg border-2 border-amber-400 bg-navy-900 p-2 text-base font-semibold text-white">
          <p>⚠ {tr('Another phone has a newer change. Yours was not saved:')}</p>
          <ul className="mt-1 space-y-2 text-sm font-normal">
            {stale.map((f) => (
              <li key={`${f.entry.playerId}-${f.entry.hole}`} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="block font-semibold">{tr('Hole {n}', { n: f.entry.hole })} · {names[f.entry.playerId] ?? '?'}</span>
                  {f.entry.statsOnly ? tr('Your putts and stats were not saved') : <>{tr('Saved: {n}', { n: f.current?.gross ?? '?' })} · {tr('Yours: {n}', { n: f.entry.gross })}{f.entry.stats ? ` + ${tr('your stats')}` : ''}</>}
                </span>
                {onUseMine && (
                  <button type="button" onClick={() => onUseMine(f)} className="min-h-[44px] rounded-lg border-2 border-white/40 px-3 font-semibold">
                    {f.entry.statsOnly ? tr('Save my stats') : tr('Use mine: {n}', { n: f.entry.gross })}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button type="button" onClick={onDismiss} className="mt-2 min-h-[44px] rounded-lg border-2 border-white/40 px-3 text-sm font-semibold">
            {tr('OK, keep what is saved')}
          </button>
        </div>
      )}
    </>
  );
}

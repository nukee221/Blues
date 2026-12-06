'use client';
import { useCallback, useEffect, useState } from 'react';
import { auctionState, type AuctionState } from '@/actions/calcutta';

/** Live bidding: the auction as it stands, refreshed every 2 seconds while the page is visible. */
export function useAuction(eventId: string) {
  const [state, setState] = useState<AuctionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const r = await auctionState(eventId);
      if (r.ok) {
        setState(r.data);
        setError(null);
      } else setError(r.error);
    } catch {
      setError('Reconnecting…');
    }
  }, [eventId]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 2000);
    return () => clearInterval(t);
  }, [refresh]);
  return { state, error, refresh };
}

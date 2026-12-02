'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { setSpectatorFollow } from '@/actions/watch';

const KEY = 'hgt-watch-follows';

function read(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}
function write(ids: string[]) {
  try {
    if (ids.length) window.localStorage.setItem(KEY, JSON.stringify(ids));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Private window or storage blocked: the star lasts for this visit only.
  }
}

/**
 * Spectators' starred players. Signed in as a spectator (`account` = their saved follows): stars are
 * saved to the account, and stars made on this phone before signing in are moved there once.
 * Otherwise they are kept on this phone only.
 */
export function useWatchFollows(account: string[] | null = null): { ids: string[]; toggle: (id: string) => void } {
  const [ids, setIds] = useState<string[]>(account ?? []);
  const merged = useRef(false);
  useEffect(() => {
    if (!account) {
      setIds(read());
      return;
    }
    if (merged.current) return;
    merged.current = true;
    const local = read().filter((id) => !account.includes(id));
    if (local.length === 0) return;
    setIds((cur) => [...new Set([...cur, ...local])]);
    void Promise.all(local.map((id) => setSpectatorFollow(id, true).catch(() => null))).then(() => write([]));
  }, [account]);
  const toggle = useCallback(
    (id: string) => {
      setIds((cur) => {
        const on = !cur.includes(id);
        const next = on ? [...cur, id] : cur.filter((x) => x !== id);
        if (account) void setSpectatorFollow(id, on).catch(() => null);
        else write(next);
        return next;
      });
    },
    [account],
  );
  return { ids, toggle };
}

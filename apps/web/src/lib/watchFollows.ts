'use client';
import { useCallback, useEffect, useState } from 'react';

const KEY = 'hgt-watch-follows';

function read(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

/** Spectators' starred players, kept on this phone only (no account). */
export function useWatchFollows(): { ids: string[]; toggle: (id: string) => void } {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => setIds(read()), []);
  const toggle = useCallback((id: string) => {
    setIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Private window or storage blocked: the star lasts for this visit only.
      }
      return next;
    });
  }, []);
  return { ids, toggle };
}

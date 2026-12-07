'use client';
import { useEffect } from 'react';
import { CLUB_COOKIE } from '@/lib/brand';

/** Remembers the signed-in person's tour or club on this phone, so the sign-in page can show it next time. */
export function RememberClub({ name }: { name: string | null }) {
  useEffect(() => {
    document.cookie = name
      ? `${CLUB_COOKIE}=${encodeURIComponent(name)}; path=/; max-age=31536000; samesite=lax`
      : `${CLUB_COOKIE}=; path=/; max-age=0; samesite=lax`;
  }, [name]);
  return null;
}

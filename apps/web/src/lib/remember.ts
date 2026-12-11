import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';

/**
 * Remember data that rarely changes (courses, tees, club names) for a few minutes instead of asking the database on
 * every page (Stephen, Dec 2026: 5 minutes). A save through the app clears it at once with coursesChanged() or
 * clubsChanged(); a change made straight in the database shows within REMEMBER_SECONDS.
 */
export const REMEMBER_SECONDS = 300;
export const COURSES_TAG = 'courses';
export const CLUBS_TAG = 'clubs';

/**
 * `fn`, remembered per set of arguments (plain values only) under `key`. Outside Next (unit tests), or with
 * REMEMBER_OFF=1, it runs `fallback` (default `fn`) every time instead.
 */
export function remember<A extends (string | number | boolean | null)[], R>(
  fn: (...args: A) => Promise<R>, key: string, tags: string[], fallback: (...args: A) => Promise<R> = fn,
) {
  const cached = unstable_cache(fn, [key], { revalidate: REMEMBER_SECONDS, tags });
  return async (...args: A): Promise<R> => {
    if (process.env.REMEMBER_OFF === '1') return fallback(...args);
    try {
      return await cached(...args);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Invariant: incrementalCache missing')) return fallback(...args);
      throw e;
    }
  };
}

function clear(tag: string) {
  try {
    revalidateTag(tag);
  } catch {
    // Outside a request (a script or unit test): nothing is remembered there.
  }
}

/** A course, tee or hole was saved: forget the remembered copies. */
export const coursesChanged = () => clear(COURSES_TAG);
/** A club's name or its members changed: forget the remembered club names. */
export const clubsChanged = () => clear(CLUBS_TAG);

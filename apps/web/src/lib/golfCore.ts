import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { parseCourse, parseSearch, type GcCourse, type GcSummary } from '@/lib/golfCoreParse';

/**
 * GolfCore client (https://api.golfcore.org/v1), an extra scorecard source next to GolfCourseAPI. Server only: the key
 * comes from GOLFCORE_API_KEY and never reaches the browser or the logs. Free plan: 500 requests a month, 10 a minute,
 * so it is only called from the commissioner's review screen, one tap at a time, with no retries.
 * GOLFCORE_FAKE=1 (e2e) answers from test/fixtures/golfcore.json.
 */
const BASE = 'https://api.golfcore.org/v1';

export const golfCoreReady = () => process.env.GOLFCORE_FAKE === '1' || !!process.env.GOLFCORE_API_KEY?.trim();

function fake(path: string): unknown {
  const fx = JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'golfcore.json'), 'utf8'));
  if (path.startsWith('/courses?')) return fx.search;
  if (path === '/courses/sunset-landing-gc') return fx.course;
  throw new ActionError(ACT.lookupNotFound, 'That course was not found on GolfCore.');
}

async function call(path: string): Promise<unknown> {
  if (process.env.GOLFCORE_FAKE === '1') return fake(path);
  const key = process.env.GOLFCORE_API_KEY?.trim();
  if (!key) throw new ActionError(ACT.lookupNotConfigured, 'GolfCore is not set up.');
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': 'GolfFormatClub/1.0 (course review)' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error('[golfcore] request failed', e instanceof Error ? e.name : 'error');
    throw new ActionError(ACT.lookupUnavailable, 'GolfCore is not answering right now. Try again later.');
  }
  if (res.status === 429) throw new ActionError(ACT.lookupRateLimited, 'GolfCore’s free limit is used up for now (500 a month, 10 a minute). Try again later.');
  if (res.status === 404) throw new ActionError(ACT.lookupNotFound, 'That course was not found on GolfCore.');
  if (res.status === 401 || res.status === 403) {
    console.error('[golfcore] key refused', res.status);
    throw new ActionError(ACT.lookupNotConfigured, 'GolfCore refused the key. Builder can check GOLFCORE_API_KEY.');
  }
  if (!res.ok) {
    console.error('[golfcore] unexpected status', res.status);
    throw new ActionError(ACT.lookupUnavailable, 'GolfCore is not answering right now. Try again later.');
  }
  try { return await res.json(); } catch { throw new ActionError(ACT.lookupUnavailable, 'GolfCore sent something unexpected.'); }
}

export async function searchGolfCore(q: string, near?: { lat: number; lon: number } | null): Promise<GcSummary[]> {
  const p = new URLSearchParams({ q, country: 'us', limit: '10' });
  if (near) { p.set('near', `${near.lat},${near.lon}`); p.set('radius', '50'); }
  return parseSearch(await call(`/courses?${p}`));
}

export async function golfCoreCourse(slug: string): Promise<GcCourse> {
  if (!/^[a-z0-9-]{2,120}$/.test(slug)) throw new ActionError(ACT.invalid, 'That is not a GolfCore course id');
  const c = parseCourse(await call(`/courses/${slug}`));
  if (!c) throw new ActionError(ACT.lookupUnavailable, 'GolfCore sent something unexpected for that course.');
  return c;
}

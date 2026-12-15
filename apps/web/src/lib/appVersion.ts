/**
 * App version check (reviewer, 2026-12-15; owner approved "app version compatibility and update messaging").
 * The shell adds `GolfFormatClubApp/1 (ios) build/<n>` to its user agent; the first apps had no build (= build 1).
 * /api/app/config says the lowest build that still works and the newest. Never force an update while this phone has
 * unsent scores or a scorecard is open: the round finishes first, and nothing waiting to send is lost.
 */
export type AppConfig = { minBuild: number; latestBuild: number };
export type UpdateState = 'none' | 'available' | 'required' | 'after-round';

export function appBuild(userAgent: string | null | undefined): number | null {
  const m = /GolfFormatClubApp\/1 \((?:ios|android)\)(?: build\/(\d{1,6}))?/.exec(userAgent ?? '');
  if (!m) return null;
  return m[1] ? Number(m[1]) : 1;
}

export function updateState({ build, config, unsent, onCard }: { build: number | null; config: AppConfig | null; unsent: boolean; onCard: boolean }): UpdateState {
  if (build == null || !config) return 'none';
  if (build < config.minBuild) return unsent || onCard ? 'after-round' : 'required';
  if (build < config.latestBuild) return 'available';
  return 'none';
}

/** Any score queue (hgt_queue_<code>, hgt_queue_round_<id>) with entries. Storage that can't be read counts as unsent. */
export function hasUnsentScores(storage: Storage): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith('hgt_queue_') || k.endsWith('_failed')) continue;
      const list: unknown = JSON.parse(storage.getItem(k) ?? '[]');
      if (Array.isArray(list) && list.length > 0) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/** A scorecard page (league card or everyday round): an update is never forced here. */
export const isScorecardPath = (path: string) => path.startsWith('/c/') || /^\/rounds\/[0-9a-f-]{36}/.test(path);

/** From env, defaulting to "every build works": a missing or bad value never blocks anyone. */
export function appConfigFromEnv(env: Record<string, string | undefined>): AppConfig {
  const n = (v: string | undefined) => (v && /^\d{1,6}$/.test(v) ? Number(v) : 1);
  const minBuild = n(env.APP_MIN_BUILD);
  return { minBuild, latestBuild: Math.max(minBuild, n(env.APP_LATEST_BUILD)) };
}

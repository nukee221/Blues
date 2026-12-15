/**
 * The address the trial app opens. Reviewer finding 3 (2026-12-16): only an explicitly approved test-site origin,
 * not "anything that isn't the live domain". Adding an origin here is a reviewed code change.
 * Kept separate from capacitor.config.ts so it can be tested on its own (scripts/trial-url.test.mjs).
 */

/** Approved test-site origins (https, no path). Empty until the test site exists (docs/mobile/STAGING.md). */
export const APPROVED_TRIAL_ORIGINS = [];

/** Never allowed, even if added above by mistake: the live league's addresses. */
const LIVE_HOSTS = ['golfformatclub.com', 'blues-web.vercel.app'];
const isLive = (host) => LIVE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

export function trialServerUrl(raw, approved = APPROVED_TRIAL_ORIGINS) {
  if (!raw) throw new Error('Set GFC_TRIAL_URL to the staging site address (https://…).');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('GFC_TRIAL_URL is not a web address.');
  }
  if (u.protocol !== 'https:') throw new Error('GFC_TRIAL_URL must start with https://');
  if (isLive(u.hostname.toLowerCase())) {
    throw new Error('GFC_TRIAL_URL points at the live site. The trial app may only open the test site.');
  }
  const ok = approved.map((o) => new URL(o).origin);
  if (!ok.includes(u.origin)) {
    throw new Error(`${u.origin} is not an approved test site. Add it to APPROVED_TRIAL_ORIGINS in scripts/trial-url.mjs (reviewed change).`);
  }
  return `${u.origin}/`;
}

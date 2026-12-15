/**
 * The address the trial app opens. Only the staging (test) site: never the live league, never plain http.
 * Kept separate from capacitor.config.ts so it can be tested on its own (scripts/trial-url.test.mjs).
 */
export const LIVE_HOSTS = ['golfformatclub.com'];

export function trialServerUrl(raw) {
  if (!raw) throw new Error('Set GFC_TRIAL_URL to the staging site address (https://…).');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('GFC_TRIAL_URL is not a web address.');
  }
  if (u.protocol !== 'https:') throw new Error('GFC_TRIAL_URL must start with https://');
  const host = u.hostname.toLowerCase();
  if (LIVE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new Error('GFC_TRIAL_URL points at the live site. The trial app may only open the test site.');
  }
  return `${u.origin}/`;
}

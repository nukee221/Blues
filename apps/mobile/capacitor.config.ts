import type { CapacitorConfig } from '@capacitor/cli';
import { trialServerUrl } from './scripts/trial-url.mjs';

/**
 * TRIAL build only (reviewer, 2026-12-15): "Do not connect experimental builds to production league data".
 *
 * `server.url` opens the staging site in the app. Capacitor's own docs say server.url "is intended for use with
 * live-reload servers. This is not intended for use in production." So this config is for the trial, on test phones,
 * against the test site. How the store build loads the site is a decision still open (see docs/mobile/TRIAL.md).
 *
 * GFC_TRIAL_URL must be the staging address; scripts/trial-url.mjs refuses the live site and anything not https.
 */
const config: CapacitorConfig = {
  appId: 'com.golfformatclub.app.dev',
  appName: 'GFC Test',
  webDir: 'www',
  server: {
    url: trialServerUrl(process.env.GFC_TRIAL_URL),
    // Shown when the site cannot be reached (no signal on the first open). On Android this page has no plugins.
    errorPath: 'offline.html',
  },
  ios: {
    // The website reads this to know it is in the app; build/<n> is for the update notice (/api/app/config).
    appendUserAgent: 'GolfFormatClubApp/1 (ios) build/1',
    // Lets the site's offline copy (service worker) work in the iPhone app: the domain is listed in Info.plist
    // WKAppBoundDomains by scripts/install-plugins.mjs.
    limitsNavigationsToAppBoundDomains: true,
  },
  android: {
    appendUserAgent: 'GolfFormatClubApp/1 (android) build/1',
  },
};

export default config;

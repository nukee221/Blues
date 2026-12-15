# Phone app trial: what was built, and one open decision

Steps 5–6 of `IMPLEMENTATION-PLAN.md`. Code in `apps/mobile` (see its README). Test site only.

## Open decision before any store build: how the app loads the site

The plan was a thin app that opens the live site with Capacitor's `server.url`. Checked against the official docs
(capacitorjs.com/docs/config, read 2026-12-15):

- `server.url`: "This is intended for use with live-reload servers. **This is not intended for use in production.**"
- `server.allowNavigation`: "**This is not intended for use in production.**"
- `server.errorPath`: "On Android the html file won't have access to Capacitor plugins."

And Apple's App Review Guidelines:

- 4.2 Minimum Functionality: an app should "elevate it beyond a repackaged website".
- 2.5.2: apps may not download code that changes features or functionality.
- 2.5.6: web browsing must use WebKit (Capacitor does).

So the planned store setup does not follow Capacitor's documented use and carries a 4.2 risk. The trial uses
`server.url` only against the test site, which is the documented use (development). Options for the store build,
for Stephen and the reviewer to choose:

1. **Keep `server.url` to the live site** (simplest; works today in many published apps) and accept the documented
   non-conformance and the 4.2 risk, reduced by the native parts (own tab bar, score vault, push, haptics, share).
2. **Bundle a small app start page** (`webDir`) that loads the live site after checking it is reachable. Same review
   risk for 4.2; avoids `server.url` but needs `allowNavigation`, which the docs also mark not for production.
3. **Bundle the scoring screens in the app** and use the site's API for data. Most work; the most clearly conforming.

No store build should be made until one is chosen.

## What the trial does (automated tests in brackets)

- Web tabs stay until the app's own tab bar says it is shown (`nativeTabsReady.test.tsx`, `e2e/in-app.spec.ts`).
- Old app builds are told to update, but never while unsent scores are on the phone (`appVersion.test.ts`, e2e).
- Unsent scores are copied into the app's own files (ScoreVault) and restored from them if the web copy is lost
  (`scoreVault.test.ts`, `scoreQueue.test.ts`; Android key guard: `ScoreVaultKeyTest`).
- The build refuses the live site (`apps/mobile/scripts/trial-url.test.mjs`).
- Android debug build compiled here (Capacitor 9.2.0, SDK 37): `app-debug.apk`, package `com.golfformatclub.app.dev`.

## Not testable here (needs real phones or a Mac)

- iPhone build in Xcode (no Mac here; the Swift plugin code has not been compiled).
- Tab bar on screen, tap → page change, badge; and web tabs hidden only after it shows.
- ScoreVault survives force-close and "clear website data"; scores restored and sent after reopening.
- iPhone: the site's offline copy (service worker) works with WKAppBoundDomains; sign-in survives restart.
- Android: sign-in cookie survives a force-close straight after signing in (WebView cookie flush).
- Offline start page on first open with no signal (Android: Try again only).
- Two phones scoring the same group; a commissioner correction reaching the scorer phone.

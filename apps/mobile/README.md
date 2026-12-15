# Phone app trial (Capacitor 9.2.0)

**Test-site build only.** It opens the staging site (`GFC_TRIAL_URL`), never the live league. The address must be
in `APPROVED_TRIAL_ORIGINS` (`scripts/trial-url.mjs`, a reviewed change; empty until the test site exists); the live
addresses (golfformatclub.com, blues-web.vercel.app) and non-https are refused even if listed. App id `com.golfformatclub.app.dev`,
name "GFC Test", so it installs beside the real app and is never mistaken for it.

Not part of the website: `pnpm-workspace.yaml` leaves this folder out, so the website's install and build don't change.

## What is in it

| Part | What it does |
|---|---|
| `capacitor.config.ts` | Opens the test site; adds `GolfFormatClubApp/1 (ios|android) build/1` to the user agent so the site knows it is in the app. |
| `www/offline.html` | Shown when the site can't be reached on open. Try again; on iPhone also lists open rounds from ScoreVault. On Android this page has no plugins (Capacitor docs), so only Try again. |
| `native/*/ScoreVaultPlugin` | App-private files for unsent scores and open rounds. The site mirrors its score queue here and restores from it (`apps/web/src/lib/native.ts`). Keys limited to `[A-Za-z0-9_-]`, 512 KB per key, atomic writes. |
| `native/*/TabBarPlugin` | The phone's own tab bar. Answers `{shown: true}` only once on screen; the site keeps its web tabs until then. |
| `scripts/install-plugins.mjs` | After `cap add`, puts the plugins into the generated project and registers them (checked text edits that stop if the starter file is not as expected). |

`android/` and `ios/` are generated and not committed.

## Build

Needs Node 24 or newer (Capacitor CLI 9), Java 21, and for iPhone a Mac with Xcode.

```sh
cd apps/mobile
npm install
export GFC_TRIAL_URL=https://<staging address>/
npm run add:android      # then: cd android && ./gradlew assembleDebug   (needs the Android SDK, ANDROID_HOME)
npm run add:ios          # then open ios/App/App.xcodeproj in Xcode
npm test                 # config guard and install-script tests
cd android && ./gradlew testDebugUnitTest   # ScoreVault key check (after add:android)
```

## Before any store build (open decision)

Capacitor's docs say `server.url` "is intended for use with live-reload servers. This is not intended for use in
production." The store build needs a decision on how the app loads the site (see `docs/mobile/TRIAL.md`).

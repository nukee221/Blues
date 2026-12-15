# Mobile readiness: report to the reviewer (2026-12-15)

Branch `claude/determined-curie-wwmvyf` (repo nukee221/Blues). **Not pushed and not on production.** No services
bought; no credentials in code. Production (`claude/golf-league-app-jftcbi`) is unchanged.

## 1. Summary of changes, in the order you set

| Step | What was done | Commits |
|---|---|---|
| 1. Plan and costs | `docs/mobile/IMPLEMENTATION-PLAN.md`: steps, costs ($0 now; Apple $99/yr and Google $25 one-time need approval). | 12a9f04 |
| 2. Isolated testing | Test-site guardrails: `APP_ENV=staging` forces fake email and fake push; the app refuses to start if staging points at the production database (`PROD_SUPABASE_REF`); noindex header; yellow "TEST SITE" banner. Builder steps in `docs/mobile/STAGING.md` (free Supabase project, Vercel Preview env with no email, push or GolfCore keys). | 12a9f04 |
| 3. Score persistence failure | Reproduced first (failing tests, 27d16ea): when the phone refused to save (storage full, private mode) scores were dropped silently. Fixed: the queue in memory is authoritative, keeps retrying the save, warns the golfer ("This phone could not save N scores. Keep this page open…"), and keeps scores the server refused on screen until the golfer checks them. Silent fallbacks removed. | 27d16ea, ae7e3e0 |
| 4. Revision conflicts | Migration 0097: every score has a server `revision` and `writer`; every change is kept in `score_history` (commissioner-only). Phones send the revision they saw; a write based on an old revision is refused and the phone is shown the current score. A commissioner correction is never overwritten by a late offline upload; the scorer sees "Hole n corrected to x by the commissioner" and can change it again after seeing it (Stephen's rulings). Stats are written only by their owner, so no separate stats revision. Falls back to the old save if code ships before the migration. | a6ddd90 |
| 5. Minimum iPhone/Android trial | `apps/mobile` (Capacitor 9.2.0), test-site only (build refuses any golfformatclub.com address), app id `com.golfformatclub.app.dev`. Native ScoreVault (app-private files, atomic writes) mirrors unsent scores and restores them if the web storage is lost. Native tab bar; web tabs stay until it answers `{shown: true}`. App update notice that never blocks a round with unsent scores. Offline page on first open with no signal. | 5404e9a, 53a1289 |
| 6. Bridge, sign-in, offline recovery tests | End-to-end tests with the app bridge faked as the shell provides it. | 8a66836 |

## 2. Automated test results (all on this branch, local database)

- Type check: pass.
- Unit tests (Vitest): **1062 passed**, 125 files.
- Database tests (pgTAP): **247 passed**, 21 files (after step 4; no database change since).
- End-to-end (Playwright, phone size), final run: **21 passed**: in-app ×4, storage-full ×2, scoring-offline,
  round-offline, everyday-round, score-corrections, score-vault ×2, app-signin, password-login, opener ×5, saved-screen.
  Earlier in step 4 a wider set of 23 scoring specs also passed (other groups, force lock, max score, Nassau, best ball…).
- App scripts (node:test): **11 passed** (live-site guard, plugin install edits on the real Capacitor 9 starters).
- Android: debug APK **compiled** here (compile SDK 37); JVM test of the vault key guard passed.
- New tests were seen to fail without their fix (the score-vault e2e for both card types, the vault unit tests,
  the Android key guard, the revision scenarios, the storage-failure tests).

Scenarios you asked for, and where they are tested:

| Scenario | Test |
|---|---|
| Two scorekeepers at once | `test/scorecard.test.ts` (revision scenarios: second writer with an old revision is refused and shown the current score) |
| Wrong phone clocks | same file: a phone clock hours ahead cannot beat a newer revision; the server's revision decides, not the clock |
| Delayed offline uploads | same file + `e2e/score-corrections.spec.ts` (late upload after a commissioner correction) |
| Commissioner corrections | `e2e/score-corrections.spec.ts`, `supabase/tests/score_revisions.test.sql` |
| Duplicate submissions | `test/scorecard.test.ts`, `test/roundScores.test.ts` (the queue resends after a lost answer: nothing changes) |
| Closed rounds | `test/scorecard.test.ts` (locked or signed card refuses), `test/roundScores.test.ts` (finished round takes no scores) |
| Scores and stats edited separately | `test/roundScores.test.ts` |
| Storage refuses to save | `test/scoreQueue.test.ts`, `e2e/storage-full.spec.ts` |
| Web storage lost in the app | `e2e/score-vault.spec.ts` |
| Sign-in after app restart | `e2e/app-signin.spec.ts` (sign-in cookies last ~400 days; none are session-only) |
| Native tabs fail to start | `test/nativeTabsReady.test.tsx`, `e2e/in-app.spec.ts` |
| Forced update mid-round | `test/appVersion.test.ts`, `e2e/in-app.spec.ts` |

## 3. Remaining limitations

1. **Store configuration does not follow Capacitor's documentation.** `server.url`: "This is not intended for use in
   production." Apple guideline 4.2 risk for a site in a shell. Three options are in `docs/mobile/TRIAL.md`; a
   decision is needed from Stephen and you before any store build.
2. **iPhone code not compiled.** No Mac here. The Swift plugins and the patch of Capacitor 9's SwiftUI starter are
   checked by script tests only.
3. **No emulator here** (no hardware virtualisation), so nothing ran on a phone, real or emulated.
4. **Same phone, clock jumps backwards:** the same scorer's newer edit can lose to its own older one if the phone
   clock is moved back mid-round. Rare; the server revision still prevents any cross-phone loss.
5. One unit test failed once in a full run while the type check ran at the same time; not reproduced in later runs.
6. Staging is not set up yet (Builder step in `STAGING.md`). Migration 0097 goes to the test project first.
7. Native push, haptics and share were built in the earlier store-app steps and are not part of the trial plugins.

## 4. Tests still needed on physical phones

1. Build the iPhone app in Xcode; fix any compile errors in the Swift plugins.
2. Native tab bar appears; tapping a tab changes page; badge shows; web tabs hide only after it appears; if the
   bar is turned off, web tabs remain.
3. Enter scores with no signal, force-close the app, clear website data, reopen: scores come back and send.
4. iPhone: the site's offline copy (service worker) works with WKAppBoundDomains; first open with no signal shows
   the offline page with the open round.
5. Android: sign in, force-close at once, reopen: still signed in (WebView cookie flush).
6. Two phones scoring the same group; commissioner correction while one phone is offline.
7. App update notice: old build shows "please update"; with unsent scores it waits until the round is done.
8. Battery and data use over a full 18-hole round.

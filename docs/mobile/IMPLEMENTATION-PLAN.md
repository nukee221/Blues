# Mobile readiness: implementation plan (step 1 of 7)

**Date:** 2026-12-15. **Branch:** `claude/determined-curie-wwmvyf`. It started from production commit `7161609`.

**Rules for this work:**
- Nothing on this branch is deployed to production.
- Nothing is bought.
- No production data, email or notifications are used.

**Inputs:**
- The architecture proposal of 2026-12-15.
- The independent reviewer's initial review.
- The owner's approval of the four proposed decisions.
- The owner's answers of 2026-12-15:
  - **Corrections:** shown on the scorer's card and kept in a history; no extra phone notification.
  - **Re-editing:** the scorer may change a corrected hole again, but only after the phone has received the correction.
  - **Test site:** free plans only.

## Order (the reviewer's)
1. Document the implementation and costs (this file).
2. Isolated testing.
3. Score persistence failure: reproduce, then fix.
4. Score revision conflicts.
5. Minimum iPhone and Android trial app.
6. Tests of the native bridge, sign-in and offline recovery.
7. Report to the reviewer.

## 2. Isolated testing

**In code:**
- `APP_ENV=staging` turns the site into a test site:
  - A permanent "TEST SITE: made-up league" banner.
  - Email always uses the fake mailer, whatever keys are set.
  - Push uses the fake pusher.
  - Search engines are told not to index.
  - Every page carries `X-Robots-Tag: noindex`.
- A check refuses to start the test site if its Supabase URL is the production project's URL. The production project ref is given to the check as `PROD_SUPABASE_REF`; it is a public identifier, not a secret.
- **Fictional data:** `supabase/seed.sql` already uses made-up players (`player01@example.test` …), which the staging database receives.

**Set up by Builder (free plans):**
- A new Supabase project (free; it pauses when idle) named `gfc-staging`.
- Migrations applied in order, then the seed.
- A Vercel environment for the branch, with *Preview* environment variables pointing at the staging project only.
- Steps are in `docs/mobile/STAGING.md`.

**Sign-in emails on the test site:** Supabase's built-in email for a new free project only delivers to members of the Supabase organisation. Testers therefore sign in with their own addresses added as test players. Fictional addresses receive nothing.

**Push before merge (owner rule: ask first):** pushing this branch to GitHub may make Vercel build a *Preview* deployment. Before any push, Builder must confirm that the Preview environment variables point at staging, not production. Until then the branch stays local.

## 3. Score persistence (CRITICAL)

**Reproduced first:** a regression test in which `storage.setItem` throws. Today the entry is lost:
- 0 pending.
- No upload.
- No error.

**Fix in `apps/web/src/lib/scoreQueue.ts`:**
1. **Memory first.** The queue holds its entries in memory, and storage is a copy. A failed write keeps the entry in memory, marks `storageFailed`, and still tries to upload.
2. **Per-entry states:**
   - `saved` (on the phone).
   - `memory` (only in memory: storage failed).
   - `sending`.
   - `synced` (the server confirmed it).
   - `failed` (the server refused it, with the reason).
3. **Warning.** While anything is memory-only, the scorecard shows an obvious red warning: "Scores not saved on this phone: keep this page open until they send" (`role="alert"`), with the count.
4. **Retry.** Every 15 s, and on `online`, `visibilitychange` and app resume, the queue retries storage and upload until both succeed.
5. **Rejected scores are kept.** A refused entry stays listed as failed, with its reason, until the scorer re-enters or dismisses it; it is never silently dropped.

**Native durable storage:** evaluated in the trial (`ScoreVault` plugin, a file in app-private storage). The web queue gets an optional second storage, used when the app offers it.

## 4. Server score revisions (CRITICAL)

**Problem:**
- League cards (`scores`) decide by the device clock (`client_ts`).
- Everyday rounds (`casual_scores`) overwrite with whatever arrives last.
- A wrong phone clock, or a late offline upload, can undo a commissioner correction or a newer score.

**Migration `0097_score_revisions.sql`** (for Builder; staging first, production only after review):
- **New columns:**
  - `scores.revision` (server-set: 1 on insert, +1 on every change, by trigger).
  - `scores.writer` (`device:<hash>`, `commissioner:<player id>`, `import`).
  - The same on `casual_scores` (a stats-only save does not raise the score's revision).
- **New table `score_history`** (league cards), written by trigger on every change:
  - Before and after values.
  - Revision.
  - Writer.
  - Time.
  - Commissioner-only read (row-level security).
- **`admin_edit_score`** marks its writes as `commissioner:<actor>`.

**Server rule** (league and everyday rounds), with no cross-device clock comparison. Each queued entry carries `baseRevision`, the revision the phone last saw for that hole.
1. No row yet: insert.
2. `baseRevision` = current revision: write, with a conditional update (`where revision = base`), so two simultaneous writers cannot both win.
3. Same phone wrote the current value: the phone's own later entry wins by its own clock. That is one clock, so it is safe. An identical repeat counts as a duplicate and changes nothing.
4. Otherwise the entry is **superseded**. The server keeps its value and returns it with who changed it.
   - The phone shows the server value.
   - If the values differ, it shows a notice ("Hole 7 for Kyle was corrected to 5 by the commissioner"); no notice when they're the same.
5. **Old pages without `baseRevision`** (cached before a deploy): the old rule still applies, except that they can never replace a commissioner's value.
6. **Unchanged:** signed cards, suspended rounds and finished everyday rounds refuse writes as today. Queued entries for them stay visible ("Not sent"), never dropped.
7. **Statistics** (everyday rounds) are written only by their owner, and separately from the score. Another phone's score never wipes a player's statistics, and a statistics edit never overwrites a newer score. *(Ruling while building: a separate `stats_revision` was dropped. Only the owner writes stats, so there is nothing for it to decide.)*

**Scorer's card:** shows the commissioner's corrections of this card from `score_history` until each one is dismissed.

**Tests:**
- **Unit (fake database):**
  - Two simultaneous scorekeepers.
  - Wrong clocks: ahead and behind.
  - Delayed offline upload.
  - Commissioner correction, then a later edit made after seeing it.
  - Duplicate submission.
  - Closed (signed) round, suspended round, finished everyday round.
  - Scores and statistics edited separately.
- **pgTAP:** revisions, the history trigger, history row-level security, and `admin_edit_score` writer marking.
- **e2e:** a correction shows on the scorer's card.

## 5. Minimum trial app (`apps/mobile`)

**Setup:**
- Capacitor 9.
- Two flavors: `dev` (`com.golfformatclub.app.dev`, pointing at staging) and `prod`. Only `dev` is built in the trial.
- Configuration checked against the official Capacitor documentation and Apple's App Review Guidelines (sources in `docs/mobile/TRIAL-REPORT.md`).

**Native parts:**
- `TabBar` plugin (iOS `UITabBar`, Android `BottomNavigationView`) with a ready signal.
- `ScoreVault` plugin.
- A bundled offline launcher that lists active rounds from `ScoreVault` and reopens one.
- A version check against `/api/app/config`.

**Website parts** (also behave correctly on the plain website):
- Web tab bar visible until native navigation confirms (`data-native-tabs="ready"`).
- User agent extended with the app and bridge version.
- `/api/app/config` (minimum versions).
- A "please update" notice that never blocks an active round with unsent scores. A forced update is refused while the phone has unsent scores; the round stays open.

**What can't be done here:** this Linux computer has no Xcode and no Android SDK. Swift and Kotlin compile, and every on-phone check, is done on the owner's Mac and phones (list in the trial report).

## Costs (no purchases made)

| Item | Cost | When |
|---|---|---|
| Supabase staging project | $0 (free plan; pauses when idle) | Now (Builder) |
| Vercel Preview for the branch | $0 (included) | Now (Builder) |
| Apple Developer Program | $99 / year | Before TestFlight (owner, needs approval) |
| Google Play developer account | $25 once | Before Play testing (owner, needs approval) |
| Firebase Cloud Messaging (separate staging project) | $0 | With the trial |
| Capacitor and plugins | $0 (open source) | Now |
| **Total now** | **$0** | |

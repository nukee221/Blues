# Store Apps (Smart Hybrid Shell) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apple and Android apps for Golf Format Club: a Capacitor shell around the live site with a native tab bar, swipe-back, haptics, share, offline screen and phone notifications that each player controls.

**Architecture:** The website gains an "in the app" mode (detected by a user-agent marker the shell adds), a notifications layer (`lib/push.ts` sender like `lib/mailer.ts`, `lib/notify.ts` who-gets-what) and Me › Notifications. A new `apps/mobile` Capacitor project loads `https://huntsville.golfformatclub.com`, adds a small native tab-bar plugin (Swift + Kotlin) that talks to the page through a JS bridge, and gets FCM tokens through `@capacitor-firebase/messaging` (messaging only).

**Tech Stack:** Next.js 15 / React 19 / Supabase (existing), Capacitor 7, Swift (UIKit UITabBar), Kotlin (Material BottomNavigationView), Firebase Cloud Messaging HTTP v1, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-store-apps-design.md`

## Global Constraints
- Every push to `claude/golf-league-app-jftcbi` only after Stephen's yes. Each migration named for Builder and noted in `docs/HANDOFF.md`.
- Before saying a task is done: `pnpm -r typecheck`, `pnpm test`, and the e2e specs for what changed (`E2E_RESET=1 pnpm e2e <spec> --trace off`, local Supabase per HANDOFF "Commands"). Restore `docs/screenshots` after e2e runs (`git checkout -- docs/screenshots`).
- Secrets only in Vercel env: `FCM_SERVICE_ACCOUNT` (Google service-account JSON). Never in code, logs, chat or the browser. Log push failures without tokens or keys.
- No analytics/tracking SDKs. From Firebase only Messaging (no `FirebaseAnalytics`, no Crashlytics).
- Read any third-party plugin's source in full before adding it (NEW-CHAT rule): `@capacitor-firebase/messaging`, any tab-bar code borrowed.
- Never tell things apart by colour alone (switch states show On/Off words).
- Security headers in `apps/web/next.config.ts` unchanged.
- Money features unchanged (hide in app only if Apple rejects, a later task, not this plan).
- In-app marker: user-agent contains `GolfFormatClubApp/1` followed by ` (ios)` or ` (android)`.
- App id `com.golfformatclub.app`, app name `Golf Format Club`, start URL `https://huntsville.golfformatclub.com`.
- Hosts that stay inside the app: `huntsville.golfformatclub.com`, `golfformatclub.com`, `*.golfformatclub.com`, `blues-web.vercel.app`.
- Notification kinds (exact keys): `tee` (Tee times and reminders), `results` (Results), `chat` (Chat), `follows` (Followed players). All start on. Email switches `email_tee`, `email_results` start on.
- Message text carries details (Stephen), e.g. `Masters: you tee off 8:10 with Dave and Terry`.

## Review Focus
1. A player with two phones (iPhone + iPad) gets the notification on both, and signing out on one keeps the other.
2. FCM says a token is dead (404 / `UNREGISTERED`): the row is deleted and the action that triggered it still succeeds.
3. `FCM_SERVICE_ACCOUNT` missing in production: nothing is sent, emails still go out exactly as today (push never blocks or breaks mail).
4. A player with "Also email me" off but no phone registered (or notifications not allowed on the phone) still gets the email.
5. The chat author never gets a notification for their own post; a commissioner finalizing an event they played in gets their own result.

Each line's test is added to the owning task (Tasks 2, 2, 2, 3, 4).

---

### Task 1: Database: phones and notification settings (migration for Builder)

**Files:**
- Create: `supabase/migrations/0096_push_devices.sql`
- Create: `supabase/tests/push_devices.test.sql`
- Modify: `apps/web/src/lib/auth.ts` (PLAYER_COLS + type), `docs/HANDOFF.md` (Builder note + migrations line)

**Interfaces:**
- Produces: table `push_devices(id uuid pk, player_id uuid → players on delete cascade, token text unique not null, platform text check in ('ios','android'), created_at timestamptz default now(), last_seen_at timestamptz default now())`, RLS on, select/delete policy `player_id = own player`, no anon. Columns on `players`: `notify_tee`, `notify_results`, `notify_chat`, `notify_follows`, `email_tee`, `email_results` (boolean not null default true), and `app_style_chosen boolean not null default false` (set true for players whose `app_style` is not `'retro'`, since `app_style` is `not null default 'retro'`, migration 0067).

- [ ] **Step 1: Write the pgTAP test** `push_devices.test.sql`: RLS enabled; a signed-in player sees only their own device rows; anon sees none; the six player columns exist with default true; `app_style_chosen` is true for a player whose style was `apple` before the migration and false for a `retro` one; deleting a player deletes their devices.
- [ ] **Step 2: Run** `npx -y supabase@2 test db` → FAIL (table missing).
- [ ] **Step 3: Write the migration** (header comment: "Builder, please run on live").
- [ ] **Step 4: Run** `npx -y supabase@2 db reset && npx -y supabase@2 test db` → PASS. `pnpm -r typecheck` → clean.
- [ ] **Step 5: HANDOFF note** "Builder, please run migration 0096_push_devices.sql on live" + update the migrations line. Commit.

### Task 2: Sending: `lib/push.ts` (FCM v1, fake for tests)

**Files:**
- Create: `apps/web/src/lib/push.ts`, `apps/web/test/push.test.ts`

**Interfaces:**
- Produces:
  - `type PushMessage = { token: string; title: string; body: string; url: string }`
  - `type PushResult = { token: string; ok: boolean; dead: boolean }`
  - `interface Pusher { send(msgs: PushMessage[]): Promise<PushResult[]> }`
  - `createFcmPusher(serviceAccountJson: string, fetchFn = fetch): Pusher`: signs an RS256 JWT with node `crypto` (scope `https://www.googleapis.com/auth/firebase.messaging`), exchanges it at `https://oauth2.googleapis.com/token`, caches the access token until 60 s before expiry, POSTs each message to `https://fcm.googleapis.com/v1/projects/{project_id}/messages:send` with `data.url` and APNs `sound: default`. 404 or error status `UNREGISTERED`/`INVALID_ARGUMENT` on the token → `dead: true`.
  - `createFakePusher(): Pusher & { sent: PushMessage[] }`
  - `getPusher(): Pusher | null`: `PUSHER=fake` → fake; no `FCM_SERVICE_ACCOUNT` → `null` (in production too: push is optional, unlike mail).

- [ ] **Step 1: Failing tests** in `push.test.ts` with a fake `fetchFn` and a generated test RSA key:
  - `sends one request per message with the bearer token and data.url`
  - `reuses the access token across sends until it expires`
  - `marks 404 and UNREGISTERED as dead, 500 as not ok but not dead`
  - `getPusher returns null without FCM_SERVICE_ACCOUNT and the fake with PUSHER=fake`
  - `never puts the private key or token in thrown errors` (error message excludes both strings)
- [ ] **Step 2: Run** `pnpm -F web test push` → FAIL.
- [ ] **Step 3: Implement** `lib/push.ts` per the interfaces.
- [ ] **Step 4: Run** → PASS. Commit.

### Task 3: Who gets what: `lib/notify.ts` and message text

**Files:**
- Create: `apps/web/src/lib/notify.ts`, `apps/web/src/lib/notifyText.ts`, `apps/web/test/notify.test.ts`, `apps/web/test/notifyText.test.ts`

**Interfaces:**
- Consumes: `Pusher`, `PushMessage` (Task 2); tables from Task 1.
- Produces:
  - `type NotifyKind = 'tee' | 'results' | 'chat' | 'follows'`
  - `notifyPlayers(admin: SupabaseClient, pusher: Pusher | null, kind: NotifyKind, items: { playerId: string; title: string; body: string; url: string }[]): Promise<Set<string>>`: returns the player ids that got at least one successful push; skips players with `notify_<kind>` false; sends to every device of each player; deletes dead tokens; never throws (logs a short error with no token).
  - `emailStillWanted(admin, kind: 'tee' | 'results', playerIds: string[], pushed: Set<string>): Promise<Set<string>>`: players who should still get the email = not pushed OR `email_<kind>` true.
  - `notifyText.ts` pure builders: `teeSheetText(eventName, teeTime, partners: string[])`, `reminderText(eventName, teeTime, courseName)`, `resultText(eventName, place: number, points: number)`, `chatText(author, body)` (body cut to 120 chars), `followRoundText(name, courseName, gross)`, `followWinText(name, eventName)`; each returns `{ title, body }`.

- [ ] **Step 1: Failing tests** (`notify.test.ts` uses `test/fakeDb.ts` and the fake pusher):
  - `sends to both phones of a player with two devices`
  - `skips a player who turned the kind off`
  - `deletes a dead token and still returns the other phone as pushed`
  - `returns an empty set and sends nothing when the pusher is null`
  - `emailStillWanted keeps the email for a player with email_tee off but no device` (Review Focus 4)
  - `emailStillWanted drops the email for a pushed player with email_tee off`
  - `notifyText`: `teeSheetText('Masters','8:10',['Dave','Terry'])` → body `Masters: you tee off 8:10 with Dave and Terry`; partners empty → `Masters: you tee off 8:10`; `resultText('Masters',3,40)` → `Masters is final: you finished 3rd, 40 points`; chat body over 120 chars ends with `…`.
- [ ] **Step 2: Run** `pnpm -F web test notify` → FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** → PASS. Commit.

### Task 4: Hook notifications into the app's moments

**Files:**
- Modify: `apps/web/src/actions/teeSheet.ts` (`sendTeeSheet`), `apps/web/src/lib/reminders.ts` (`sendDueReminders`, `sendReminderNow`), `apps/web/src/actions/bracket.ts` (match reminders), `apps/web/src/actions/points.ts` (`finalizeEvent`), `apps/web/src/actions/chat.ts` (`postMessage`), `apps/web/src/actions/rounds.ts` (`finishRound`)
- Test: `apps/web/test/notifyHooks.test.ts`, e2e `apps/web/e2e/push.spec.ts`

**Interfaces:**
- Consumes: `notifyPlayers`, `emailStillWanted`, `getPusher`, text builders (Task 3).
- Rules: tee/results: push first, then email only `emailStillWanted` players (mail call shapes unchanged otherwise). chat: everyone on the tour except the author, kind `chat`, url `/chat`. follows: `finishRound` with `finished=true` and not practice → followers (migration 0031 follows) of each player on the card, url `/rounds/{id}`; `finalizeEvent` → followers of the winner, url `/events/{id}`. Chat and follows pushes run in `after()` so the action replies at once.
- Note for Stephen (deviation from spec): "earns a trophy" has no single moment in the code (trophy rooms are worked out when viewed), so it is left out; event wins and rounds are in.

- [ ] **Step 1: Failing tests** `notifyHooks.test.ts` (fake db, fake pusher, fake mailer):
  - `tee sheet: pushed player with email_tee off gets no email; player without phone gets email`
  - `finalize: each finisher gets resultText with their place and points; the commissioner who played gets theirs too` (Review Focus 5)
  - `chat: the author gets no push` (Review Focus 5)
  - `finished casual round notifies followers, practice round does not`
  - `with no pusher, emails are exactly as before` (Review Focus 3)
- [ ] **Step 2: Run** `pnpm -F web test notifyHooks` → FAIL.
- [ ] **Step 3: Implement** the hooks.
- [ ] **Step 4: Run** unit tests → PASS; then e2e `push.spec.ts` with `PUSHER=fake` exposed through a test-only route guarded like other e2e fakes: send a tee sheet, expect one fake push to a registered test device and the email still sent with defaults. Run existing `tee-sheet`, `chat`, `points`, `reminders`, `everyday-round` e2e specs → PASS. Commit.

### Task 5: In-app mode on the website

**Files:**
- Create: `apps/web/src/lib/inApp.ts`, `apps/web/test/inApp.test.ts`, `apps/web/e2e/in-app.spec.ts`
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/components/TabBar.tsx`, `apps/web/src/app/login/*` (code-first), `apps/web/src/lib/publicPaths.ts`

**Interfaces:**
- Produces:
  - `appPlatform(userAgent: string | null): 'ios' | 'android' | null` (marker from Global Constraints)
  - `async function inAppPlatform(): Promise<'ios' | 'android' | null>` (reads `headers()`)
  - Layout sets `<html data-in-app="ios|android">`; when in app: `TabBar` renders nothing (the native bar replaces it; `RoundInPlayBar` still renders, sitting at `bottom: env(safe-area-inset-bottom)`); the style used = `apple` on iOS when `app_style_chosen` is false (signed out: no `hgt_style` cookie); `actions/appStyle.ts` sets `app_style_chosen = true` whenever a player picks a style. The website itself is unchanged (still `retro` by default).
  - Login page in app: the "type the code from the email" box shown first, link-sign-in below it.

- [ ] **Step 1: Failing tests**: `appPlatform` for iOS, Android, Safari (null), empty (null). e2e `in-app.spec.ts` with a context `userAgent` containing `GolfFormatClubApp/1 (ios)`: web tab bar hidden; `html[data-in-app="ios"]`; new player sees Apple style; login shows the code box first. Same pages without marker unchanged.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** unit + `in-app`, `navigation`, `page-frame`, `app-style`, `store-ready` e2e → PASS. Commit.

### Task 6: Phones register; Me › Notifications; sign-out and Delete my account

**Files:**
- Create: `apps/web/src/actions/push.ts`, `apps/web/src/app/me/NotificationSettings.tsx`, `apps/web/src/components/PushRegister.tsx`, `apps/web/src/lib/native.ts`
- Modify: `apps/web/src/app/me/page.tsx`, `apps/web/src/actions/account.ts` (`deleteMyAccount`), `apps/web/src/app/me/LogOutForm.tsx`, `apps/web/package.json`
- Test: `apps/web/test/pushActions.test.ts`, e2e `apps/web/e2e/notifications.spec.ts`

**Interfaces:**
- Produces:
  - `registerDevice(token: string, platform: 'ios' | 'android'): Promise<ActionResult<null>>`: upsert on token (moves a token to the signed-in player), sets `last_seen_at`.
  - `unregisterDevice(token: string): Promise<ActionResult<null>>`: deletes only the caller's row.
  - `setNotifySettings(s: { tee: boolean; results: boolean; chat: boolean; follows: boolean; emailTee: boolean; emailResults: boolean }): Promise<ActionResult<null>>`
  - `lib/native.ts` (client): `isNative()`, `haptic('light' | 'success')`, `shareSheet({ title, text, url })` (falls back to `navigator.share`), `pushToken(): Promise<string | null>` (asks permission, returns FCM token via `@capacitor-firebase/messaging`), `onPushTap(cb: (url: string) => void)`. Uses `window.Capacitor` only when present; does nothing on the website.
  - `PushRegister` (client, in layout when signed in and in app): after sign-in shows once a plain card "Get notified about tee times, results and chat" with **Turn on** / **Not now**; Turn on → `pushToken()` → `registerDevice`. Remembers "Not now" in localStorage. Tapping a notification → `router.push(url)`.
  - Me › Notifications (only in app): four rows Tee times and reminders, Results, Chat, Followed players, each with an On/Off switch showing the words; under Tee times and Results an "Also email me" switch.
  - Sign out (in app): `unregisterDevice(currentToken)` before sign-out. `deleteMyAccount`: deletes all the player's `push_devices` and add it to the HANDOFF list of deleted things.
- Dependencies (apps/web): `@capacitor/core`, `@capacitor/haptics`, `@capacitor/share`, `@capacitor-firebase/messaging` (read its source in full first; record that in HANDOFF).

- [ ] **Step 1: Failing tests**: `registerDevice moves an existing token to the new player`; `unregisterDevice cannot delete another player's token`; `deleteMyAccount removes all devices`. e2e `notifications.spec.ts` (app user-agent): Me shows Notifications with four switches reading On; turning Chat off reads Off and persists after reload; without the app marker the section is absent.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Add haptics to score entry save and main buttons via `haptic('light')`; existing share buttons call `shareSheet`.
- [ ] **Step 4: Run** unit + `notifications`, `profile`, `store-ready`, `logout` e2e → PASS. Commit.

### Task 7: Native tab bar bridge (web side) and Universal Links files

**Files:**
- Create: `apps/web/src/components/NativeTabSync.tsx`, `apps/web/src/app/.well-known/apple-app-site-association/route.ts`, `apps/web/src/app/.well-known/assetlinks.json/route.ts`, `apps/web/test/wellKnown.test.ts`
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/lib/publicPaths.ts` (add `/.well-known`)

**Interfaces:**
- Produces (bridge contract the native plugin in Task 9 implements):
  - Page → native: `window.Capacitor.Plugins.TabBar.setTabs({ tabs: { href, label, icon }[], play: { href: '/rounds/new' | null } })` on load and when the player's tab set changes (`tabsFor(onTour)`; signed out → `tabs: []` hides the bar); `TabBar.setCurrent({ href })` on every route change; `TabBar.setBadge({ href: '/chat', count })` from the same unread count the web dot uses.
  - Native → page: event `tabTap` `{ href }` → `router.push(href)`.
  - AASA JSON: `applinks.details[0] = { appIDs: ['<APPLE_TEAM_ID>.com.golfformatclub.app'], components: [{ '/': '/*' }] }` with `APPLE_TEAM_ID` from env; served `application/json`. assetlinks: `[{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.golfformatclub.app', sha256_cert_fingerprints: [ANDROID_SHA256] } }]` from env `ANDROID_SHA256`. Either env missing → 404.
- [ ] **Step 1: Failing tests**: well-known routes return the JSON above with env set and 404 without; `NativeTabSync` (with a stubbed `window.Capacitor`) calls `setTabs` with TOUR_TABS for a tour player, OWN_TABS for a self-signed-up player, `[]` signed out, and `setCurrent` after navigation.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Commit.

### Task 8: Privacy page

**Files:** Modify `apps/web/src/app/privacy/page.tsx` (+ Spanish in `apps/web/src/i18n/es.ts`); test in `apps/web/e2e/store-ready.spec.ts`.

- [ ] **Step 1: Failing e2e** expects the privacy page to contain: "the app keeps a notification code for each phone", "notification text (names, tee times) passes through Apple's and Google's notification services", "turn them off on Me › Notifications or in your phone's settings".
- [ ] **Step 2: Run** → FAIL. **Step 3: Write the section** (plain words, both languages). **Step 4: Run** → PASS. Commit.
- [ ] **Step 5: Ask Stephen to push Tasks 1–8** (website side; nothing visible outside the app except the privacy page). Builder runs 0096 first.

### Task 9: `apps/mobile`: the Capacitor shell

**Files:**
- Create: `apps/mobile/package.json`, `apps/mobile/capacitor.config.ts`, `apps/mobile/www/index.html` (offline page), `apps/mobile/ios/**` and `apps/mobile/android/**` (generated by `npx cap add ios` / `npx cap add android`), `apps/mobile/ios/App/App/TabBarPlugin.swift`, `apps/mobile/android/app/src/main/java/com/golfformatclub/app/TabBarPlugin.kt`, `apps/mobile/README.md`
- Modify: `pnpm-workspace.yaml` only if `apps/*` doesn't already include it (it does).

**Interfaces:**
- Consumes: the bridge contract in Task 7; marker from Global Constraints.
- `capacitor.config.ts`: `appId: 'com.golfformatclub.app'`, `appName: 'Golf Format Club'`, `server: { url: 'https://huntsville.golfformatclub.com', allowNavigation: ['huntsville.golfformatclub.com', 'golfformatclub.com', '*.golfformatclub.com', 'blues-web.vercel.app'], errorPath: 'index.html' }`, `ios.appendUserAgent: 'GolfFormatClubApp/1 (ios)'`, `android.appendUserAgent: 'GolfFormatClubApp/1 (android)'`, `ios.contentInset: 'never'`, `backgroundColor: '#0a1838'`.
- iOS: `WKWebView.allowsBackForwardNavigationGestures = true`; `TabBarPlugin` shows a system `UITabBar` (SF Symbols: calendar, trophy, number, bubble.left.and.bubble.right, person.crop.circle, house, list.bullet, chart.bar, building.2) pinned to the bottom, plus Play as a separate trailing item; hides when `tabs` is empty; badge via `tabBarItem.badgeValue`; emits `tabTap`. Associated Domains entitlement `applinks:huntsville.golfformatclub.com`, `applinks:golfformatclub.com`. Push capability + background mode remote-notification. Icons/launch from `brand/app-icon-*.png`.
- Android: `BottomNavigationView` with the same contract (Material icons); back button → web back, else exit; App Links intent filter for both hosts; `google-services.json` added by Stephen (not committed: add to `.gitignore`; same for `GoogleService-Info.plist`).
- Pull to refresh: iOS `UIRefreshControl` on the web view's scroll view, Android `SwipeRefreshLayout`, both reloading the page; turned off on the round scorecard (`/rounds/` and `/c/` paths) so a downward swipe never reloads mid-entry.
- Photo picker: the existing `<input type="file" accept="image/*">` opens the system picker in both web views; add `NSPhotoLibraryUsageDescription` and `NSCameraUsageDescription` ("To add your profile photo") to Info.plist.
- Offline page `www/index.html`: navy, flag, "No connection", **Try again** button reloading the start URL.
- [ ] **Step 1:** Scaffold (`pnpm create`/`npx cap init`, `npx cap add ios`, `npx cap add android`) here; confirm `npx cap sync` runs clean on Linux (iOS pods/SPM resolve on the Mac later).
- [ ] **Step 2:** Write both plugins and register them; Swift/Kotlin compile is checked on Stephen's Mac in Task 10.
- [ ] **Step 3:** `README.md`: what each file is, how to run on the Simulator. Commit (no push without Stephen's yes).

### Task 10: On Stephen's Mac: first run, Firebase, TestFlight and internal testing

**Files:** Create `docs/STORE-APPS.md` (Stephen's steps, short and numbered, plain words; screenshots requested back from him).

- [ ] **Step 1: Write `docs/STORE-APPS.md`**:
  1. Apple: Account › Membership details: check it says Active (renew the $99 if not) and the Entity type; tell Claude.
     Google: the old Play account was closed by Google (Mar 20, 2024, unused) and can't be reopened. Make a **new personal
     account** in Stephen's name ($25, ID check; Stephen chose personal 2026-12-14). New personal accounts must run a
     **closed test with at least 12 testers for 14 days** before production: recruit 12+ players with Android phones
     early (their Google account emails go in the tester list).
  2. Install Xcode and Android Studio; `git clone`, `pnpm install`, `cd apps/mobile && npx cap open ios`.
  3. Firebase: new project "Golf Format Club", **Analytics off**, add iOS app `com.golfformatclub.app` and Android app; download `GoogleService-Info.plist` / `google-services.json` into the paths in Task 9; upload the APNs key (.p8) from Apple; create a service account key and paste it into Vercel env `FCM_SERVICE_ACCOUNT` (never in chat); set `APPLE_TEAM_ID` and `ANDROID_SHA256` in Vercel.
  4. Run on the Simulator and on his iPhone; send Claude screenshots.
  5. Create the demo review account (password sign-in, no real data).
  6. Archive and upload to TestFlight; Android closed test with 12+ players for 14 days (required for the new personal account), then apply for production.
- [ ] **Step 2:** Work through Stephen's screenshots: fix what's off (tab bar look on iOS 27.2, safe areas, swipe-back, offline page, notifications arriving and opening the right page).
- [ ] **Step 3:** Draft store listings (name, subtitle, description, keywords, privacy label / Data safety answers, gambling questions answered honestly, review notes with the demo login) in `docs/STORE-APPS.md`; Stephen checks and submits.
- [ ] **Step 4:** HANDOFF note with everything done and what's waiting on Apple/Google. Commit; ask Stephen to push.

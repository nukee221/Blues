# Apple and Android store apps: design

Date: 2026-12-14. Decided with Stephen (commissioner) in chat. Status: draft for Stephen's approval.

## Why
Stephen wants Golf Format Club **in the App Store and Google Play**, so players (and later other leagues) can find it by
searching and it feels like a real app, natural on **iOS 27** (current: 27.2.1, 27.3 in beta). Phone notifications come
with it. The website (huntsville.golfformatclub.com) stays the main product and keeps changing almost daily.

## Goals
- One iPhone app and one Android app, listed in both stores, under Stephen's existing developer accounts.
- Feels native where people notice: the bottom tab bar, swipe-back, haptics, share sheet, photo picker, launch screen,
  app icon, notifications.
- Every website fix reaches the apps at once, with no store update (screens load from the live site).
- Phone notifications: tee times and reminders, results, chat, followed players. Each player picks which kinds on Me.

## Non-goals
- No full native rebuild now (maybe later, screen by screen: the round scorecard is the likely first candidate).
- No offline-first app. Without internet the app shows a "No connection, try again" screen; a round scorecard that is
  already open keeps its existing offline saving.
- No in-app purchases or paid plans yet (that's the January 1, 2027 talk, docs/PAID-PLANS.md).
- The website does not get web push in this project.

## Anti-goals (a failure even if it works)
- Store apps that fall behind the website, or need a store update for ordinary fixes.
- Notifications that are noisy or can't be turned off.
- Any key or secret in the app bundle or the browser. Any tracking or analytics SDK (Firebase Analytics included).
- Money features changed on the website because of Apple. They stay as they are; only if Apple rejects for betting are
  dollars, pots, Calcutta and Venmo hidden **in the store apps only** (NEW-CHAT rule).

## Constraints (from NEW-CHAT.md and HANDOFF)
- Stephen is not a programmer and is colorblind: never tell things apart by colour alone. Steps for him are short,
  numbered, plain words, with screenshots where possible.
- Stephen has a Mac: iOS builds and uploads run on it (Xcode), with step-by-step instructions. No paid cloud build
  service.
- Both store accounts exist (Stephen will find the logins).
- No tracking; keep as little data as possible; the privacy page (/privacy) must match what the app does.
- Security headers in next.config.ts stay (X-Frame-Options DENY / frame-ancestors 'none'). A Capacitor WebView loading
  the site as its main page is not a frame, so they still apply.
- Builder (the bot) runs migrations on live; each new migration is named for Builder and noted in HANDOFF.
- Every push needs Stephen's yes. Live deploys from branch claude/golf-league-app-jftcbi.

## Approaches considered
1. **Smart hybrid shell (Capacitor + native pieces): chosen.** A thin native app (Capacitor) that loads the live site,
   with native iOS/Android parts for the tab bar, gestures, haptics, share, photos and notifications. Fixes go live at
   once; about 4–6 weeks. Picked by Stephen: "Smart hybrid shell for now".
2. Plain frame (Capacitor, no native UI): faster (2–3 weeks), but feels like a website and is likelier to be questioned
   by Apple review (guideline 4.2, minimum functionality).
3. Full native rebuild (SwiftUI + Android, or React Native): the most natural feel, but many months for hundreds of
   screens, then every feature built twice. Not now.
- Ruled out: PWABuilder one-click wrapper (weak iOS notifications, likelier rejection); bundling the site inside the
  app (it needs its server for scores, sign-in and saving).
- Why Capacitor over a React Native WebView shell: the app is already a React website; Capacitor is made for that, and
  React Native would add a second toolkit without a better feel.

## The design

### The shell
- New folder `apps/mobile`: a Capacitor project (iOS and Android). `server.url` = `https://huntsville.golfformatclub.com`.
  huntsville.golfformatclub.com, golfformatclub.com and its subdomains (and blues-web.vercel.app for testing) open inside
  the app, so other leagues can come later without a store update (Claude's call); everything else opens outside; every other link (GolfCore course pages,
  Venmo, OpenStreetMap credits, mail links) opens outside, in Safari / the browser or the other app.
- App name "Golf Format Club", the icons and navy colour already made in `brand/` (app-icon-*.png, #0a1838), a native
  launch screen with the flag on navy.
- The site knows it is inside the app (Capacitor's `Capacitor.isNativePlatform()`, plus a cookie or user-agent marker
  set by the shell) and then: hides its own web tab bar (`TabBar.tsx`, `.app-dock`), makes the "apple" app style
  (migration 0083) the default on iPhone for anyone who never picked a style (the picker on Me still works; Claude's
  call), and uses safe-area padding for the native bars.

### Native pieces
- **Tab bar:** a real UITabBar on iOS (system glass look of the installed iOS, so iOS 27 styling comes from the
  system) and a Material bottom navigation bar on Android, with the same tabs each player sees on the web today
  (`lib/nav.ts`: tour players Events, Standings, Code, Chat, Me; self-signed-up players their own set, e.g. Feed, Rounds,
  Stats, Clubs, Me), and no bar when signed out. **Play** stays a separate round button at the end of the bar, as on the
  web (on iOS, the tab bar's separated trailing item) (Claude's call). Tapping a tab tells the web view to open that page (client-side navigation, so the
  existing tab preloading still works). The web view tells the native bar which tab is current, and the Chat tab shows
  the same new-messages badge the web dot shows today. The in-play round bar (`RoundInPlayBar`) stays web, above the
  native bar.
- **Swipe-back** from the left edge on iOS (WebView back/forward gestures on), Android back button = page back.
- **Haptics** on score entry and main buttons (Capacitor Haptics), only inside the app.
- **Share sheet** where the site shares today (trophy shares, results), and the **photo picker** for profile photos.
- **Pull to refresh** on pages where it makes sense (leaderboards, feed, chat).
- **No connection** screen in the shell with a Try again button.

### Sign-in inside the app
- Sign-in emails open in the phone's mail app, so the link opens Safari, not the app. Inside the app the sign-in page
  leads with "type the code from the email" (already built, 6–8 digits). Password sign-in still works.
- Universal Links / App Links (`/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json`) so tapped
  links to huntsville.golfformatclub.com (tee-sheet emails, sign-in link) open the app when it's installed.

### Notifications
- Sent with **Firebase Cloud Messaging (FCM) HTTP v1** for both phones (iOS through FCM's APNs link), **messaging only:
  no Firebase Analytics or other SDKs**. Server key (a Google service-account JSON) lives only in Vercel env
  (`FCM_SERVICE_ACCOUNT`), never in code, chat or the browser. The APNs key is uploaded to Firebase by Stephen.
- The app asks permission the first time it's needed (after sign-in, with a plain screen first explaining what comes),
  not at first launch.
- New table (migration for Builder, e.g. `0096_push_devices.sql`): `push_devices` (player_id, token, platform,
  created_at, last_seen_at), RLS so a player sees only their own rows. Tokens are removed on sign-out, on Delete my
  account, and when FCM says a token is dead.
- Player choices: four on/off settings on Me › Notifications (a new section, only shown in the app): Tee times and
  reminders, Results, Chat, Followed players. **All start on.** Stored on the player (columns in the same migration).
- **Email too? Player picks (Stephen).** The two kinds that also have emails (Tee times and reminders, Results) get a
  second switch, "Also email me". It starts **on**, so nothing changes for anyone until they turn it off (Claude's call).
  With it off and the notification on and a phone registered, that player gets the notification only. Players without
  the app always keep their emails. Sign-in emails and other emails are not affected.
- What triggers each kind (same moments as the emails where there is one):
  - **Tee times and reminders:** tee sheet sent (`sendTeeSheet`, actions/teeSheet.ts), evening-before reminder
    (`sendDueReminders` / `sendReminderNow`, lib/reminders.ts), bracket match reminders (actions/bracket.ts).
  - **Results:** event finalized (`finalizeEvent`, actions/points.ts): your finish and points.
  - **Chat:** a new league chat post by someone else (`postMessage`, actions/chat.ts).
  - **Followed players:** a player you follow (player follows, migration 0031; not spectator follows) posts a round to
    the feed, wins an event (finalized first place) or earns a trophy (Claude's call).
- Message text carries useful details (Stephen's choice), e.g. "Masters: you tee off 8:10 with Dave and Terry".
  Tapping a notification opens the matching page in the app.
- Sending never blocks the action that triggers it (fire after the save; failures logged without tokens or keys).
- Privacy page: say that the app keeps a notification token per phone, that notification text (names, tee times)
  passes through Apple's and Google's notification services, and how to turn them off.

### Store listings and review
- Account types are unknown until Stephen finds the logins (both "not sure yet"). Plan for the worst case: a newer
  personal Google Play account needs a **closed test with 12 testers for 14 days** before going public, so recruit 12
  players for the Android test early. For Apple, check whether the seller name is Stephen's or a company's before the
  first upload (changing it takes weeks).
- Both stores: name Golf Format Club, privacy URL `https://huntsville.golfformatclub.com/privacy`, Delete my account
  already in Me (required). Apple's privacy label: name, email, photos, scores (no tracking). Google's Data safety the
  same.
- Apple review needs a test login: a demo player account (no real player data) Stephen creates, with password sign-in.
- Age/gambling: money features stay; answer the stores' gambling questions honestly (no real-money gaming in the app;
  payments happen outside it). If Apple rejects for betting, hide money features in the app only (site unchanged).
- Release: TestFlight (Apple) and internal testing (Google) with a few players first, then the stores.

### Testing
- Web side: unit tests for the "in the app" switches and notification text; e2e (Playwright) with an "app" user-agent
  marker for hidden web tab bar, Me › Notifications, code-first sign-in. A fake FCM sender in tests (like `MAILER=fake`).
- Native side: run on the iOS Simulator and an Android emulator on Stephen's Mac, then TestFlight / internal testing on
  real phones. Screenshots of each step to Stephen.

## Steps for Stephen (outside the code)
1. Find the Apple Developer and Google Play logins; check both are active (Apple renews yearly).
2. Install Xcode (and Android Studio) on the Mac, following written steps.
3. Make a Firebase project (free), add the two apps, upload the APNs key; put the service-account JSON in Vercel env.
4. Create the demo account for Apple review.
5. Fill in the store listings (text drafted by Claude), upload builds, submit.

## Left to the builder
- Exact Capacitor plugins for the native tab bar (community plugin vs. a small custom Swift/Kotlin plugin) and how the
  web view and bar stay in step.
- How the site detects the app (user-agent marker, cookie or both).
- Batching notifications (e.g. one per tee sheet per player), retries, and dead-token clean-up.
- Store screenshots and listing text (drafted for Stephen to check).
- The order of the work, in small steps that each end with tests and Stephen's yes before a push.

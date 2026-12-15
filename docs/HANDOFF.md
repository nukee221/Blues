# Handoff for a new work session

Read `docs/ROADMAP.md` first: it has the plan, the working style, and the next unticked step.

## Start here: latest state (2026-12-06, end of session)
- **Bare domain golfformatclub.com (Stephen: "Yes", 2026-12-13).** `golfformatclub.com` is on Vercel project `blues-web`, and `www.golfformatclub.com` is on it too, set to redirect (308) to `golfformatclub.com`. `huntsville.golfformatclub.com` is unchanged. Cloudflare (DNS only, like huntsville): apex A records `golfformatclub.com` → `216.198.79.1` and `64.29.17.1`; `www` CNAME → `297261f4fabfa4e6.vercel-dns-017.com`. MX/TXT email records untouched; DNS snapshot before the change: `/workspace/Blues-snapshots/dns-before-apex-2026-12-13.json`. Code: before this, the middleware sent signed-out visitors from `/` on the bare domain to `APP_URL`/login, i.e. to huntsville. Now the middleware, `/auth/callback`, `/auth/confirm/complete` and sign-out use `browserOrigin` (lib/publicOrigin.ts), which keeps the browser on the address it used when that is `APP_URL`'s host, `golfformatclub.com`, `www.golfformatclub.com` or `blues-web.vercel.app`; any other host still falls back to `APP_URL`. `APP_URL` stays `https://huntsville.golfformatclub.com`, so links in emails (reminders, event changes) still use huntsville. Sign-in link emails use Supabase's Site URL (`{{ .SiteURL }}/auth/confirm?...`), which is huntsville, so emailed links open huntsville whichever address asked for the link; they still sign the player in. `emailRedirectTo` (`originFromHeaders`) is unchanged, still `APP_URL`.
- **Squabbit old tees cleaned up (Stephen, 2026-12-10, live DB only, no migration).** "We never looked at rating with Squabbit, so get rid of the old tees and match by color only." 12 "(old import)" tees (11 were 72.0/113 placeholders, plus Cherokee Blue and one Goose Pond Lake White that held real numbers) were merged into the real same-color men's tee on the same course: their 29 rounds were re-pointed and the old tees (and their holes) deleted. Par and stroke index were identical on all 12 pairs, and stored scores, gross, playing handicaps and points_awards were unchanged (checked). Round count stayed 34. **Later the same evening (Stephen chose to merge it anyway):** Hampton Cove – River "White (old card)" (2 rounds: Hackers Cup Season Championship r2, net; Open 2023 r1, gross) was merged into River White the same way (snapshot Blues-snapshots/before-river-old-card-merge-*.json, audit_log tee_cleanup). Its stroke index differed from White. All cards had 18 holes, so round net totals, standings order and stored scores/points are unchanged; only per-hole net strokes on Hackers Cup r2 moved (scorecard hole nets). Open 2023 is gross with playing handicap 0, so nothing displayed changed there. League handicap: the old card was 72.0/113 (skipped as unrated), so those rounds now count and some non-GHIN players' league handicaps moved. **Still left alone:** Redstone – Warrior "Red" 72.0/113 (1 round), the only Red there, so it needs a rating fix, not a merge. **Visible effect:** league handicap and stats are computed live from tee rating/slope, so rounds that were skipped as "unrated" now count; the league handicap moved for about 49 non-GHIN players (a few get a number for the first time). Snapshot: Blues-snapshots/before-squabbit-tee-cleanup-*.json (outside the repo). The importer still creates 72.0/113 tees when the export has no ratings; Claude may want it to match by color on the existing course instead.
- **New task (Stephen: "Do it", 2026-12-07): GolfCore course import + duplicate course merge.** See the section
  "For Claude: GolfCore course import + duplicate merge" below.
- **Settle up with Venmo / Cash App (Stephen, 2026-12-10; needs 0091_pay_handles.sql, for Builder).** Me › "Venmo /
  Cash App" (/me/pay) saves players.venmo / players.cashapp (typed @/$ and links cleaned; lib/settleUp.ts). On the
  everyday card a "Settle up" box under the games adds every money game together (each game reports its balances
  through useGameMoney in components/SettleUp.tsx) into the fewest payments; the payer gets "Pay with Venmo" /
  "Pay with Cash App" links (person, amount, note "Golf at <course>: Skins + Nassau"). Stephen chose no paid ticks.
  Before 0091 the page says it isn't switched on and the card shows payments without buttons. e2e settle-up.spec.ts.
- **"Terry added you to a round · Join" (2026-12-10):** the Home / My rounds / Feed "Round in play" card names who
  started an everyday round when it wasn't me (inPlayServer addedBy, first name) and says Join; my own round still says
  "Back to it". e2e round-in-play.spec.ts.
- **Speed (Stephen, 2026-12-11: "everything lags when pushing buttons", no migration):** (1) every page and server
  action did 2–3 trips to the Supabase Auth server (middleware, layout and page each called `auth.getUser()`); now
  `getClaims()` in middleware.ts and lib/auth getCurrentPlayer, which is wrapped in React `cache()` (once per request).
  getClaims checks the token locally only with asymmetric signing keys; with the legacy shared secret it still calls
  the Auth server (see Builder item b). The middleware also skips /sw.js, /brand/ and image files. (2) casualRoundView
  asked ~20 database questions one after another; now in parallel (one Promise.all), and the round page loads other
  groups alongside. (3) components/NavProgress.tsx: a gold bar across the top the moment a link is tapped (capture-phase
  click; Next's Link cancels the bubbling one). A root loading.tsx was tried and dropped: once a page streams, notFound()
  can't send 404 (everyday-round and watch e2e check it). e2e navigation.spec.ts "a tapped link shows the loading bar".
  **Part 2 (2026-12-11, Stephen: Events/Standings/Code/Chat felt 2–3x faster than the rest):** measured with a 40 ms
  delay on every database call (a temporary proxy in front of local Supabase; /me was 800 ms, Events 120 ms). Now in
  parallel: Me (getMyFollows' ~15 lookups, league handicap, goals), handicapRounds (tour and everyday halves together,
  rounds and scores together, every tee looked up at once), roundsInPlay, playerStatRounds, loadFeed, finderCourses,
  My rounds, Home's standings, roundForMe and the rest of casualRoundView. After: Home 160, My rounds 200, Me 260,
  Stats 250, round card 250, Play 290, Feed 290 ms (Events 110–170).
  **Part 3 (2026-12-11, Stephen chose):** buttons change the screen at once and save in the background, going back
  with a message if the save fails: Feed like / comment ("sending…") / delete comment (FeedCard), Follow (FollowButton),
  Tee off and Nudge (RoundClock), Register / Withdraw (RegisterButton), Join / Leave the skins or Nassau (SkinsOptIn).
  e2e instant-buttons.spec.ts slows every server action to 2 s and expects each change within 0.7 s.
  **Part 4 (2026-12-11, Stephen chose):** the bottom tabs and Play load in the background (TabBar Link prefetch), and a
  copy is used for up to 30 seconds (next.config experimental.staleTimes.static = 30), then fetched fresh. Found on the
  way: the chat-dot check was a server action, and Next queues server actions with page changes, so a tab tapped while
  it ran made Next reload the whole page afterwards (and drop the early copies). It is now GET /api/chat/new; opening
  the chat marks it read with POST /api/chat/read from ChatRoom, not in the page (a background load must not mark it
  read). No migration. e2e tab-preload.spec.ts. Keep global, always-running checks off server actions.
  **Part 5 (2026-12-11, Stephen chose 5 minutes, all three):** lib/remember.ts keeps tee details (getTeeInfo), the
  tour / first-club name at the top (brandServer) and the Play course list (finderCourses, stored compactly to stay
  under Next's 2 MB a cache entry) for 5 minutes in Next's data cache. Saves in the app clear them: coursesChanged()
  in saveCourse, applyGolfCore, the course map centre, close/reopen, the course library run, lookups and the Squabbit
  import; clubsChanged() in every club and membership save and renameTour. **A change made straight in the database
  (Builder SQL) shows within 5 minutes**, or at once after any course save in the app. Any new code that writes
  courses, tees, holes, clubs or club_members must call coursesChanged() / clubsChanged(). Normal e2e runs set
  REMEMBER_OFF=1 (tests write courses directly); e2e remember.spec.ts checks it with E2E_REMEMBER=1. No migration.
  **Part 6 (2026-12-12, Stephen: opening the app felt slow; chose "show last screen at once"):** sw.js is now also
  registered with scope / (SavedScreen on / and /feed). A home page load gets the phone's saved copy at once and a
  fresh copy is fetched and saved behind it; the worker tags the copy it serves (<meta name="hgt-saved"> in <head>) and
  the page then does one router.refresh (also when Next's own copy is over 30 s old), showing "Updating…" (or "No signal · showing your last saved screen"). Within 15 s of serving a saved
  copy the worker goes network-first, so a refresh that falls back to a full load can't loop. /_next/static files are
  now cache-first (hashed names never change). Only pages carrying data-hgt-home are saved (not the sign-in page or a
  redirect). Log out and the sign-in page wipe the saved home and round pages (lib/savedPages). No migration.
  e2e saved-screen.spec.ts; unit test/serviceWorker.test.ts.
  **Part 7 (2026-12-12, Stephen chose Home only and WebP):** Home shows its top at once (name, shield, season, the
  Enter code and Feed buttons, last year's champions) and streams the round in play, Next event and Your standing in
  with Suspense ("Loading…" boxes, words not just grey). Pictures: shield 172 KB → 25 KB, flag 48 KB → 6 KB, event logos
  ~15 KB → ~3 KB as .webp next to the PNGs (public/brand). The app uses the .webp; emails, the favicon and the
  home-screen (apple) icon keep the PNGs. sw.js now keeps flag-icon.webp for offline. No migration.
  **Hole map picture and score totals (2026-12-12, from Stephen's round):** the hole map stayed plain green because the
  sharp USGS NAIP picture is made to order and took ~10 s cold. Now the quick USGS tiles (USGSImageryOnly, zoom 16, the
  deepest USGS serves) show at once with "Sharper picture loading…", and the sharp picture fades in over them. Its
  address now depends on the tee and green only (lib/holeMap holePictures), so with GPS on the scorecard loads each
  hole's sharp pictures ahead (USGS lets phones keep them 12 h). Scorecard totals are a table: Out (holes 1–9), In
  (10–18), Total with to-par, Net; a 9-hole round shows Total and Net. USGS imagery only, no keys. No migration.
- **GPS plan steps 3–4 (2026-12-13, Stephen chose both, tap-around tracing, greens + bunkers + water).**
  **Builder, please run migration `0093_course_feature_hole.sql` on live** (adds `course_features.hole`: null = matched
  at view time as before; 1–18 = the commissioner's choice; 0 = "not a hole's green"; changes no rows, safe to rerun).
  Until it runs, everything works as before; Save on a trace and the Pick buttons say "needs database update 0093".
  Admin › Courses › Course map now has three modes: **Tee & green** (as before), **Trace outline** (Green / Bunker /
  Water; tap round the edge, numbered spots you can drag, Undo spot, Start again, Save; a green is saved for the chosen
  hole and replaces that hole's last traced green; source 'admin', so an OSM re-import keeps it) and **Pick outline**
  (tap an outline: "Make it hole N's green", "Not a hole's green (practice green)", "Let the app match it", and Delete
  for traced ones). Greens with a hole show a "Hole N green" label on the map (words, not colour). An OSM re-import
  keeps hole choices by osm_way. lib/holeMap holeFeatures: the chosen green first (traced before OSM), else the
  view-time match leaving out greens chosen for other holes or marked 0 (a trace wins when two hold the green point).
  lib/courseGeo readFeatures reads with or without the column. Also fixed: the Course map went blank after any save
  that refreshed the page (the map was rebuilt because the centre came back as a new object). Audit rows for every
  save, choice and delete. Tests: test/holeMap.test.ts, e2e hole-map "trace a green, then pick it".
- **Speed leftovers (2026-12-13, Stephen chose):** game setup Start / Save / Stop on all eight everyday games now close
  at once into a one-line "Starting Stableford…" (GameParts useGameSave + GameSaving, data-testid game-saving) while
  the save runs; the board shows when the round's new copy arrives (the setup waits for the `game` prop to change),
  and a failed save brings the form back with the entries and the reason. Practice round flips at once and stays
  tappable (latest tap wins; a failed save flips back). In-round picks (wolf partner, shamble and scramble drives)
  were already instant. e2e instant-buttons covers Practice round and Start/Stop Stableford. No migration.
- **Next part starts early (2026-12-13, Stephen: "if an area gets done faster then we start the next region
  quicker"):** lib/courseLibrary partsToStart: parts whose date has come start as before; when nothing is queued and no
  part is due, the next part in date order starts now (one at a time; without OpenStreetMap an early part waits rather
  than going on with the list alone). The daily share (30 calls, ~15 courses) still sets the pace, so this stays within
  GolfCourseAPI's terms. Unit test in test/courseLibrary. No migration.
- **Panama now, Savannah later (2026-12-13, Stephen: not going to Savannah now; a friend in Panama will test):** Panama
  starts 2026-12-13 (was Jan 4) and Georgia 1 "Savannah and the coast" moves to Jan 4. The e2e OSM fake now answers
  only for Alabama (US-AL), and the library test opens Alabama 1 by link. Same 30 calls a day.
- **South Georgia moved to Dec 21 (2026-12-14, Stephen, for Kinderlou Forest Golf Club in Valdosta).** Georgia 2 "South Georgia" (18 courses, Kinderlou already on its list) now starts 2026-12-21 (was Dec 28), right after Alabama 2. It fills its list on Dec 18 and waits for Stephen's OK, or starts sooner if Alabama 2 finishes early. Same 30 calls a day. No migration.
- **Course library: 30 calls a day, listed parts only (2026-12-13, Stephen).** LIBRARY_CALLS_A_DAY 20 → 30: about
  15 courses a day instead of 10 (North Alabama, 24 courses from Dec 14, done in about 2 days). The parts keep their
  weekly dates. **Do not speed this up or load whole states:** GolfCourseAPI's terms (section 3) forbid automated
  loops that compile a substantial share of their courses, and that gets a key banned, on the free or a paid plan
  alike. A "state a day" change (600 calls a day) was built and then dropped before it was pushed. The library stays
  limited to the parts already listed (Alabama, Georgia, Panama, plus any state Stephen adds later for a trip) at a
  modest daily number (about 30 calls). Courses outside those lists come in only when a player searches for one
  (Add for everyone / course lookups). Whole states only with written permission from GolfCourseAPI support first.
  No migration.
- **Course map: right start spot and quicker sharp photo (2026-12-13, Stephen after tracing HCC and Plantation 1–4:
  "took forever waiting for sharping", and the map opened at his home).** Plantation had no saved spot, so "Use my
  location" saved his home as the course's lat/lon (used by weather and "near me"). Now (lib/courseCentre): the map
  opens on the middle of the placed tees and greens (outline corners if none), ignoring a saved spot over ~2 miles
  (3,500 yds) from them; with nothing saved it offers "Start next to <course with the same first two words>" (opens
  the map only, saves nothing); the button is now "Use my location (only on the course)". lib/courseGeo
  recentreCourse runs on every tee/green save and before a traced outline is checked: no spot, or one ~2 miles from
  its holes, moves to the middle of its tees and greens (audit row "moved to the middle of its tees and greens").
  **Plantation's spot fixes itself on Stephen's next saved tee, green or outline there; no Builder step.** Photos:
  picking a hole loads that hole's two USGS pictures (the scorecard's own holePictures: whole hole + green close-up,
  green up in ~1 s locally) on their own map panes under the outlines, and starts loading the next and last holes'
  pictures; the per-view photo now covers the view plus 30% and isn't asked again while the view stays inside it or
  inside the hole's pictures. e2e course-map "start next to a same-name course…", unit test/courseCentre. No migration.
- **Speed part 8 (2026-12-13, Stephen chose both: measure every page and trim the download):** every page timed as a
  signed-in player with 40 ms added to each database call (a scratch proxy in front of local Supabase). Most pages
  were 50–240 ms. Three asked the database one call after another and are now in parallel: the event page
  (575 → 283 ms), the leaderboard (actions/leaderboard roundBoard in three steps, the event board's rounds at once,
  and the page's "latest round with scores" in one read; 576 → 287 ms) and Admin › event (35 calls in a row;
  1228 → 469 ms). Download: the leaderboard and Watch pages carried the Supabase browser code (~60 kB compressed)
  for live updates; lib/liveScores now loads it after the board is on screen, and Watch (which polls) never loads
  it: 183 → 120 kB first load. The round card (29 kB compressed) was left whole on purpose: split-out pieces would
  not be on the phone if first needed with no signal. No migration.
- **Round in play bar (2026-12-13, Stephen chose: bar above the tabs, opens on the hole I was on).** Leave the
  scorecard for another page and "⛳ Round in play · Hole N · Back to it →" sits just above the bottom tabs
  (components/RoundInPlayBar, in TabBar). Not on the round's own pages (/rounds/<id>…, /c/<code>) or on Home, Feed and
  My rounds, which already show the card. GET /api/me/in-play gives the first roundsInPlay entry (rounds others added
  me to count); cached 30 s, asked again straight after leaving a round. The hole comes from this phone's saved spot
  (lib/roundHole: casual card key, and the tour card /c/<code> now remembers its hole slot too and reopens on it).
  body[data-in-play] adds room under the page (globals.css). e2e round-in-play-bar. No migration.
- **Wedge swings (2026-12-13, Stephen chose: PW, GW, SW, LW; allow for both; show a guess).** My bag's wedge rows have
  Full, 10:30 and 9:00 boxes (guess 70% / 50% of full until typed). Saved in players.club_yards under keys like
  "SW:1030" and "SW:9" (no migration). Suggestions can name a swing, e.g. "Sand wedge 10:30 (70)". lib/bag WEDGES /
  SWINGS / swingKey (tested); e2e club-suggest covers it.
- **Club suggestions (2026-12-13, Stephen chose: type my yards, show in the GPS box, off the tee and on the hole map,
  both clubs when between).** **Builder, please run migration `0094_club_yards.sql` on live** (players.club_yards jsonb,
  object or null; no grant to other players; changes no rows; safe to rerun). My bag has "How far I hit them" boxes
  (grey hint = a guess from the index: typical mid-handicap carries ×1.1 at 0–5 … ×0.85 at 29+); Save my bag saves both
  (before 0094 the bag saves and it says distances aren't on yet). GET /api/me/club-yards (lib/bagServer myClubYards)
  feeds HoleGps once GPS or the map is on: within 40 yds of the tee "Off the tee: …" (par 3 the club for the length;
  short par 4 a lay-up leaving ~100; else the longest club), otherwise "Club: …" for plays-like (or straight) yards,
  never the driver from the fairway; "· a guess: set my yards" while any club is guessed. The hole map adds the club to
  a tapped spot and for what's left. lib/bag clubYards / suggestClub / teeSuggestion / suggestionText (tested);
  e2e club-suggest.
  **Builder, please check and report (no code needed unless they differ):** (a) Supabase Project Settings › General ›
  Region, and Vercel blues-web Settings › Functions › Function Region. If they are not the same area, set the Vercel
  function region next to the database (us-east-1 = iad1 Washington, us-east-2 = cle1 Cleveland, us-west-1 = sfo1)
  and say which in this file. (b) Supabase Auth › JWT Keys: if it still uses the legacy JWT secret, tell Stephen;
  moving to the new asymmetric signing keys lets the sign-in check skip the Auth server (do not rotate without asking).
  **Builder result (2026-12-10, Stephen approved):** (a) they differed: Supabase is us-east-2, Vercel functions were iad1. Builder set the blues-web function region to cle1 (project setting functionDefaultRegions, no code change) and redeployed production commit ec363bb (deployment dpl_FD2VmnYPjUfvAKUwdjxoAaUA9JhM, regions [cle1]; live x-vercel-id iad1::cle1). The Ignored Build Step skips a redeploy of an unchanged commit, so it was set to "exit 1" for that redeploy and then restored to its old value. (b) already asymmetric: user tokens are ES256, and /auth/v1/user calls stopped after the getClaims deploy, so getClaims checks locally. No key changes.
- **More clubs in My bag (Stephen, 2026-12-10, migration 0092_more_clubs.sql — Builder: please run on live):**
  Mini driver, 4 wood, 7 hybrid and chipper (keys MD, 4W, 7H, Ch in lib/bag.ts CLUBS; off-the-tee chips say "Mini D"
  and "Chipper"). 0092 widens players_bag_check and casual_scores_tee_club_check. Before it runs, saving a bag with a
  new club says it isn't switched on yet (database update 0092); scores are not affected. e2e my-bag.spec.ts.
- **Terry's offline bugs (2026-12-10, Android, issues #1 and #2, no migration):** (1) the everyday card's 30 s
  `router.refresh()` with no signal made Next 15 do a full page load (its fallback when a refresh fetch fails), which is
  Chrome's offline dinosaur, losing a half-typed score; it now polls with the `roundLatest` server action only when
  online and on screen. sw.js also keeps `/rounds/<uuid>` (marker `data-hgt-round`, second registration with scope
  /rounds/, RegisterServiceWorker scope prop) and the header logo, so the card opens with no signal; Log out
  (me/LogOutForm) drops those copies. ScoreBox saves what was typed when the phone switches apps. Stats entered before
  the score are kept on the phone (localStorage hgt_stats_draft_round_<id>). (2) "goes back a hole": the card opened on
  the first hole the server had no score for; it now reopens on the hole this phone was last on (hgt_hole_round_<id>,
  lib/casualRound openingHole, Stephen chose). e2e round-offline.spec.ts.
- **Dave's scoring bugs (2026-12-10, iPhone, no migration):** (1) quick taps on +/− were lost or the number went
  wrong: iPhone took a fast second tap as a double-tap zoom (buttons now `touch-manipulation`), and the card's 30 s
  page refresh could arrive with older scores and undo a tap (CasualCard keeps this phone's taps from the last 2 minutes
  on top until the server has them); (2) the page jumped on every tap: the "saved on this phone" banner came and went
  with each save; it now shows only after 5 s or on an error; (3) typed scores (Stephen chose "Typed box"):
  components/ScoreBox.tsx, number keypad, saves on Done/next box, 1–20 (tour card: up to its max), on the everyday
  card and the tour scorecard (scorer only); +/− kept. e2e score-typing.spec.ts.
- **Export a round (Stephen, 2026-12-09, no migration):** "Export this round" under the everyday card and "Export all
  my rounds" on My stats. Choices: Text for AI or coach (Copy / Share… / Download) or Spreadsheet (CSV), and for a round
  Just me or Whole group (others' scores only, never their hole stats). lib/roundExport.ts (pure: roundText, roundsText,
  toCsv with formula-safe cells), lib/roundExportServer.ts (exportCasualRound needs me in the round, exportMyRounds),
  routes /rounds/[id]/export and /stats/export (?format=text|csv&who=me|group&download=1), components/ExportPanel.tsx.
  Tour rounds are only in "all my rounds" (no per-tour-card export yet). e2e round-export.spec.ts.
- **GPS front/middle/back plan (Stephen, 2026-12-08): see `docs/GPS_PLAN.md`.** Most of it is already built (0078 hole map); the gap is data, and OSM has Cherokee's 18 numbered hole lines.
- Branch `claude/golf-league-app-jftcbi`, live at https://huntsville.golfformatclub.com (deploys on push). Always
  `git pull --no-rebase origin claude/golf-league-app-jftcbi` first: Builder (a bot that runs migrations on the live
  Supabase) pushes doc notes to this branch.
- Done this session: Nassau, Calcutta (3 types), member/guest (+ shamble/scramble/alt shot), pace-of-play map, pace by
  player (slow players kept apart in Make groups), Batch 6 steps 1–3: course map (Goose Pond Lake loaded), GPS on the
  scorecard, everyday rounds. Details are in the notes further down (search for each name).
- Migrations: applied on live through **0096 push devices** (store apps step 1; applied on live 2026-12-14, version 20261214151052; 0095 course library review 20261213204042; 0094 club yards 20261213042950; 0093 course feature hole 20261213040750; 0092 more clubs 20261211025332). Update this line after each one.
- Batch 6 step 4 League handicap done (no migration; notes below, search "League handicap (Batch 6 step 4").
- Batch 6 step 5 Weather done (migration **0062_round_weather.sql** applied on live; notes below, search "Weather (Batch 6 step 5").
- Batch 6 step 6 Stats done (migration **0063_hole_stats.sql** applied on live; notes below, search "Stats (Batch 6 step 6").
- Batch 7 step 1a Open sign-up done (migration **0064_open_signup.sql**, applied on live). players.on_tour
  (default true) marks the tour roster; self sign-ups are false. `requireTourPlayer()` (lib/auth) on tour pages
  sends them to /rounds; `assertOnTour()` (lib/tourAccess) in tour actions; RLS: is_tour_player() on chat and
  event sign-up; public_players lists on_tour only. Admin lists filter `.eq('on_tour', true)`. e2e: signup.spec.ts.
- Batch 7 step 1b Clubs done (migration **0065_clubs.sql**, waiting for Builder). Tables clubs (pending/active/
  declined, one is_tour) and club_members (invited/requested/active, admin/member), players.findable. Triggers keep
  players.on_tour = active member of the tour club; commissioners count as tour-club admins in code
  (lib/clubs.ts isClubAdmin). Merging players skips a club row the kept player already has. Pages /clubs,
  /clubs/[id], /clubs/[id]/players/[playerId] (admins only: League handicap card, components/LeagueHandicapCard).
  Actions in actions/clubs.ts; ActionButton runs a bound server action. e2e: clubs.spec.ts; pgTAP clubs.test.sql.
- Batch 7 step 2 Feed done (migration **0066_feed.sql**, waiting for Builder). feed_likes / feed_comments keyed by
  item "<playerId>|tour:<groupId>" or "|everyday:<roundId>" (lib/feed.ts, tested); lib/feedServer.ts loadFeed reuses
  handicapRounds per person (max 40 people, 30 items). Pages /feed, /players/[id], /players/[id]/follows. e2e
  feed.spec.ts. Test emails made by new specs start with "z" so older specs that take "first players by email" still
  get player01…; stats.spec and league-handicap.spec share player09 and clash when run back to back (pass alone).
- Batch 7 step 4 Games in everyday rounds done: Stableford, skins, Nassau, best ball, scramble, wolf, Vegas, Shamble
  (lib/games/*, actions/games.ts, components/*Game.tsx + GameParts, view loaded in lib/casualRoundServer.ts, shown in
  CasualCard; e2e stableford, round-skins, round-nassau, round-best-ball, round-scramble, round-wolf, round-vegas,
  round-shamble; skins/nassau/best-ball.spec.ts are the TOUR event games). Migration 0074 vegas applied on live;
  **0075_shamble_game.sql** applied on live. Vegas flips on gross birdie/eagle; shamble drives saved in
  settings.driveUsed ("A:7"). The user's rule for games: give the group every option at setup.
- Batch 7 step 5 Trophy room done (migration **0076_trophy_shares.sql**, applied on live). lib/trophies.ts (pure,
  test/trophies.test.ts), lib/trophiesServer.ts (trophyRounds = handicapRounds + course, handicap, putts; trophyExtras:
  places from points_awards of final events, game wins via lib/games/winners.ts), lib/trophyPage.ts, components
  TrophyCards / TrophyIcon / TrophyFilters / SharePrompt, actions/trophies.ts answerMoment; pages /trophies,
  /trophies/board, /players/[id]/trophies (dark pages); feed items carry shared trophies. e2e trophies.spec.ts.
- Batch 7 step 6 Better score entry done (migration **0077_score_entry.sql**, waiting for Builder). HoleStats has
  green, penaltyTypes, fairwayBunker, firstPutt, madePutt (lib/golfStats.ts: STAT_COLS(_77), statsFromRow/ToRow, girOf);
  saveRoundScores falls back to the old columns before 0077. HoleStatsPanel (Simple / Full, setScoreEntry),
  casual_rounds.practice (setPractice; handicapRounds leaves practice out unless { practice: true }, which playerStats
  passes), /rounds/[id]/card WholeCard, StartRoundForm practice + whole card. e2e score-entry.spec.ts.
- Batch 7 step 7 Hole map done (migration **0078_hole_map.sql**, applied on live): course_features (OSM green,
  bunker, water outlines; holes matched at view time in lib/courseGeo), course_points kind front/back, hole_notes
  (service role only). lib/holeMap.ts (pure: frame, bearing, greenDepth, hazardYards, holeFeatures, parseOverpass,
  naipUrl), components/HoleMap.tsx (portal, SVG over the USGS exportImage), HoleGps shows Front/Back and a Hole map
  button, actions/holeMap.ts (importCourseFeatures, myHoleNotes, saveHoleNote), CourseMapEditor Front/Back + import.
  e2e hole-map.spec.ts. After 0078 is live, Builder: run "Bring in outlines from OpenStreetMap" for Goose Pond Lake
  (Overpass would not connect from the cloud workspace, so the e2e uses drawn outlines).
- Hole map motion plan saved for later (ROADMAP, end of file). Not built.
- Batch 7 step 8 Course finder done (migration **0079_course_finder.sql**, applied on live): courses.gcapi_id /
  city / state / address / location_checked_at / added_by, tees.yards, holes.yards, course_favorites (service role).
  lib/courseFinder.ts (pure: nines, targetYards, recommendTee, courseHistory, sortCourses, bestMatch, sameTee),
  lib/courseFinderServer.ts (finderCourses, locateCourses), actions/courseFinder.ts (setFavorite, courseExtras,
  searchAllCourses, addCourseFromLookup, locateCoursesNow), components/CourseFinder.tsx in StartRoundForm,
  LocateCoursesButton on Admin › Courses. GOLFCOURSE_FAKE=1 (e2e) answers from test/fixtures; COURSE_LOCATE_OFF=1
  turns off the background lookup. e2e course-finder.spec.ts (+ support/course.ts chooseCourse). After 0079 is live,
  Builder: press "Look up locations and yards" once (uses up to 16 of the day's 35 GolfCourseAPI calls).
- Commissioner override (2026-12-08, no migration): lib/forceLock.ts (pure: missingHoles, holesText,
  lockedByCommissioner = locked with < 2 signatures), lib/forceLockServer.ts forceLockCore (WD chosen players, set
  locked/signed_at, audit after.action 'force_lock' with reason, finalizeForGroup). Actions forceLockCard (signing.ts),
  endEventAnyway (points.ts: lock all unsigned, then finalizeEvent). components/ForceLock.tsx on CardAdmin and the
  admin event page. e2e force-lock.spec.ts.
- Club weekly money games (2026-12-08, **0086_club_weekly_games.sql**, applied on live 20261208005850): tables club_weekly_games,
  club_weekly_signups. lib/weeklyGame.ts (pure: gameDay, weeklyResults: field skins + places, splitCents, moneyList),
  lib/weeklyGameServer.ts (weekView: signed-up players' 18-hole casual rounds at the course that day, the one with
  most holes scored; seasonWeeks; clubAccess), actions/weeklyGames.ts (save, stop, signUpWeekly). Pages
  /clubs/[id]/weekly/new, /[gameId], /[gameId]/edit; section on the club page (hidden before 0086: the read returns
  null). e2e weekly-games.spec.ts.
- goals.ts: Break goals compare the round date with the goal's Central date (was UTC; evening goals missed that day).
- Handicap percent (2026-12-07, no migration): lib/handicapAllowance.ts (playStrokes: round(full × pct/100), then
  minus the lowest if offLow; netText). GameParts NetFields/initialHcp/hcpOut. The client sends full handicaps in
  `strokes` with `percent`/`offLow`; actions/games.ts `allow()` stores `strokes` as played and `fullStrokes` (only
  when not 100%/off). Games read `strokes` as before. e2e handicap-percent.spec.ts.
- Other groups out today (2026-12-07, 0084 round_reactions, applied on live 20261207230854; 0085 adds group_id/from_group/from_label for tour, applied on live 20261207232645
  groups): lib/groupReactions.ts (pure: emoji, needles, labels, linking rule), lib/groupGames.ts (pure: gameLine per
  kind, lastHoleBest, scoreLine for tour), lib/otherGroupsServer.ts (everyday: same course and date, both with any
  game, sharing an active club or both with a tour player; tour: same round_id; reactionsFor by round_id or
  group_id), actions/groupReactions.ts (sendReaction, tourNeighbours, sendTourReaction; 10 a minute per player or
  group). components/OtherGroups.tsx (RoundOtherGroups from the round page; TourOtherGroups polls on /c/[code]).
  Feed items carry `reactions` for both. e2e other-groups.spec.ts.
  React button (2026-12-09, Stephen): each other group shows one "React" button; the emoji, needles and Write… open
  under it and close after a send (OtherGroups.tsx).
- Hole map motion (2026-12-07): lib/motion.ts (cubicBezier, EASE, SPRING, runSpring, runTween; all instant under
  Reduce motion). HoleMap: open/close is a clip-path animation from the GPS box (HoleGps passes `origin`); top bar
  swipe uses inline translateY + spring; the target has a drawn spot (`shown`) separate from the real one (numbers);
  photos preload with new Image() and fade in (a reused <image> element never fires load again); CSS .press/.fade-in.
- Getting around (2026-12-07): lib/nav.ts has the tabs (TOUR_TABS/OWN_TABS), isMainPage, pageAbove (the page list
  there must gain any new page with no page one level up) and visit (the back stack, kept in sessionStorage
  hgt_visits). components/TabBar.tsx (floating bar in .app-dock, Play link to /rounds/new), SideMenu.tsx (portalled
  to body: the header's blur would trap a fixed panel, and the closed panel must not widen the page),
  BackButton.tsx. Full-page screenshots unpin the bar with `.app-dock { position: static !important; }`.
  e2e navigation.spec.ts.
- Apple style (2026-12-07, 0083 adds 'apple' to players.app_style; applied on live, version 20261207195520): globals.css [data-theme='apple'] plus a
  prefers-color-scheme dark block, so it follows the phone. Tailwind `white` is now `--ink` (black text in Apple
  light, white elsewhere); solid white backgrounds use `bg-paper`. Hooks: header .app-header, nav .app-tabbar/.tab,
  event banner .event-banner/.poster-only. layout.tsx sends a light and dark theme-color. e2e app-style.spec
  (screenshots style-apple-*) and contrast.spec (retro, apple light, apple dark) check it.
- Full e2e run fixed (2026-12-07): all 103 pass in one run (about 5 minutes). feed, opener login, stats and trophies
  now make their own player (e2e/support/players.ts freshPlayer/removePlayer) instead of sharing seed players; opener
  stage 1 counts only the 12 seed players; browser errors are tagged with their test file and the opener check counts
  only its own; the hole map test waits at most 20 seconds for the USGS picture. New tests that count a player's rounds,
  shares or sign-in should use freshPlayer too.
- Batch 7 step 9 Goals done (migration **0080_goals.sql**, applied on live): table goals (service role only).
  lib/goals.ts (pure: kinds, goalRounds, reading, met, progress, statusOf, suggestions), lib/goalsServer.ts
  (loadGoals marks achieved_at/value/round the first time a goal is met; asks = reached goals with no
  trophy_shares row, moment `g:<goalId>`), actions/goals.ts (addGoal saves start_value; max 12 open; answerGoal),
  /goals page, GoalsCard on Me and My stats, "Goals reached" on my own /trophies only. e2e goals.spec.ts.
- Course library done (migration **0081_course_library.sql**, applied on live): lib/courseLibrary.ts (pure: parts,
  weeks, parseOsm, partFor nearest centre, partEntries checks the lists), src/data/courseLibrary (Alabama hand list,
  7 parts), lib/courseLibraryServer.ts (runCourseLibrary: seeds due parts from Overpass + list, then looks up 2 queued
  courses a run within 30 GolfCourseAPI calls a day (20 until 2026-12-13; Stephen raised it to speed up the lists); links hand-added courses by name and distance; closed: true never
  added), cron/reminders runs it (COURSE_LIBRARY_OFF=1 turns it off; e2e sets it plus OSM_FAKE=1),
  /admin/courses/library (Run now, Still open?, Closed/Reopen), finder hides courses.closed_at. saveLookupCourse is
  shared with "Add for everyone". e2e course-library.spec.ts. Overpass can't be reached from the dev sandbox; on Vercel it can.
  Panama (one part, country 'Panama', osmArea 'PA') and Georgia (7 parts) added to src/data/courseLibrary/index.ts.
  A part can carry its own startsOn (2026-12-08 reorder: GA 1–2 = Savannah/coast and South Georgia on Dec 21/28,
  Panama Jan 4, AL 3–7 Jan 11–Feb 8, GA 3–7 Feb 15–Mar 15); partsByWeek orders the lookup queue by start date.
  searchName strips accents, the English name in brackets and " – course"; bothNames keeps the list's two-language
  name as the course name. Lookup summaries/courses carry the country; outside the US, courses.state is the country.
  Next list: Missouri, starting 2027-03-22.
- Wrong match fix (2026-12-07): the background lookup had matched Colonial to a course in Australia. Migration
  **0082_clear_wrong_course_match.sql** (applied on live, version 20261207175001) clears any match with an Australian address or a location south of the equator
  (gcapi_id, town, state, address, yards; location only when it came from the match). locateCourses now only takes
  results within 25 miles of the course, or within 250 miles of Huntsville when it has no location (nearbyResults).
- **Next step:** Batch 7 is done. Ask Stephen what is next (course library batches, the saved motion plan, or the
  full-run e2e order fix). Also talk through the course library
  (ROADMAP, after step 7): state-by-state weekly batches starting with Alabama, Panama, Georgia, Missouri, South Carolina.
- Hole map imagery (Stephen, 2026-12-06): use **USGS NAIP only** for now. Good follow-up, not now: add an Esri World
  Imagery switch if a course looks blurry or out of date on USGS. Builder would make the free ArcGIS Location Platform
  account and put a referrer-restricted key in Vercel env only (never in code or chat). Esri tiles may not be stored and
  stop at z19 at Goose Pond. See "Batch 7 findings" item 2.
- Name: lib/brand.ts (APP_NAME, splitGolf), lib/brandServer.ts (tourName, clubNameFor), RememberClub cookie hgt_club, renameTour action; e2e brand.spec.ts.
- Then: Batch 5 step 6 AI recaps and
  step 7 GHIN (needs USGA approval).
- Not built yet: yardage per tee, players adding courses.
- How the commissioner likes to work: short plain replies, one roadmap step per session, phone-sized screenshots of
  every change (SendUserFile), and the migration file name to pass to Builder at the end.
- Keep the Squabbit files and standings PDFs (players' emails and phone numbers) out of the repo.
- Local testing: start Docker (`dockerd`; if it says a stale pid, remove /var/run/docker.pid), then
  `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io npx -y supabase@2 start -x studio,imgproxy,edge-runtime,logflare,vector,supabase-pooler,storage-api,postgres-meta`;
  e2e from apps/web: `SHOT_DIR=<scratchpad>/shots E2E_RESET=1 pnpm e2e <name>`; unit `npx vitest run`; types
  `npx tsc --noEmit -p .`; stop with `npx -y supabase@2 stop`. Known flaky under full load (pass alone):
  courseForm.test.tsx and eventForm.test.tsx "Cancel closes the confirm step", courseLookupUi.test.tsx.

## Terry's list from the Cherokee round (2026-12-08)

Stephen's answers: My bag then club off the tee; shot clock = hole timer vs pace target + Nudge; sign-in = add
**password** (no Google/Apple for now); quick fixes first.
- DONE: tab bar stuck mid-screen on iPhone (TabBar hides while a text box has the keyboard; e2e tab-bar-typing).
- DONE: "Round in play · Back to it" on Home, My rounds and Feed (lib/inPlayServer.ts roundsInPlay: my unfinished
  everyday rounds from today/yesterday, and today's unlocked tour group card /c/<code>). Anyone added by name sees the
  round, not only who started it (the card already refreshes every 30 s). Guests added by typed name can't open it.
- DONE: penalties on the everyday card: red dot on the hole button, "⚠ 2 penalties: OB, Water" under my score
  (golfStats penaltyText). e2e round-in-play.
- Cherokee GPS: GPS plan step 2 is DONE (no migration): "Bring in outlines from OpenStreetMap" now also reads the
  numbered hole lines, previews "Hole positions from OpenStreetMap" (par mismatch warned) and "Use these for N holes"
  fills only empty tees and greens. Stephen or Builder still has to press it on Cherokee (and on Goose Pond – Lake).
  GPS step 5 (phone polish) is DONE too: see docs/GPS_PLAN.md. Steps 3–4 (assign outline by hand, trace green) next.
- **For Claude: Cherokee elevations were missing after the OpenStreetMap placement (Dec 8, about 7:45 PM CT).** Stephen placed 33 of Cherokee's 36 tee/green points with "Use these for 17 holes". Afterwards **18 of the 36 points had no elevation** (`course_points.elev_ft` null): hole 1 tee and green (placed by hand earlier), 3 green, 6 tee and green, 8 green, 9 tee, 11 tee and green, 12 tee, 13 tee, 14 tee and green, 15 green, 16 tee and green, 17 green, 18 green. Builder filled all 18 from the same USGS EPQS lookup the app uses (`lib/elevation.ts`: feet, rounded to 0.1), one audit row (actor Stephen). Hole 1: tee 966.5 ft, green 918.4 ft (tee 48.1 ft higher, downhill). Hole 3: tee 985.0 ft, green 916.9 ft (tee 68.1 ft higher). Both match Stephen's description.
  - **FIXED (2026-12-09, Claude):** lib/elevation.ts asks USGS 4 at a time (`usgsElevationsFt`), retries once, and stops
    at a 40 s budget; saveOsmHolePoints saves the points first, then fills heights, and says how many are missing;
    fillElevations uses the same helper and now writes an audit row; the map page has maxDuration 60.
  - **Why null:** `saveOsmHolePoints` (`actions/holeMap.ts`) looks up the elevation for every new point at once with `Promise.all`. That is up to 36 calls to USGS in parallel, each with an 8-second timeout, and `usgsElevationFt` returns null on any error or timeout. With 33 points placed, about half came back null. The hole 1 points placed by hand also got null, so USGS was slow or failing then too. Builder got all 18 by querying one at a time. **To fix:** look the elevations up a few at a time (or one after another) with a longer timeout and one retry, and/or show the "Look up missing elevations" button more clearly after an OSM placement. The existing `fillElevations` action already fills nulls one by one, but it writes no audit row.
- DONE (0088 applied on live): My bag (/me/bag, link on Me; players.bag text[], typical 14-club bag
  until set, max 14) and club off the tee (casual_scores.tee_club; "Off the tee" row on My stats in Simple and Full,
  can be tapped before the score and is sent with it). My stats › "Off the tee": tee shots, fairways %, hole to par by
  club. lib/bag.ts (tested). Before 0088 the card still works (no tee club saved; Save my bag says it isn't on yet).
  e2e my-bag.
- DONE (0089 applied on live): hole timer + Nudge on the everyday card (components/RoundClock,
  lib/roundClock.ts tested, reuses lib/pace pacePosition). "Tee off: start the clock" with a target (3:30–4:30, default
  4:15); without it the clock starts one hole's target before the first finished hole. Shows time on this hole, round
  time, on pace / N min behind (green/amber/red like tour pace). "Nudge the group" (once a minute, actions/rounds
  nudgeGroup) shows a banner + buzz on the other phones (within the card's 30 s refresh); OK hides it on that phone.
  Before 0089 the timer is hidden. e2e round-clock.
- DONE (no migration): password sign-in. Me › "Password for signing in" (/me/password, actions/account setPassword:
  8–72 characters, admin updateUserById). Login: "Sign in with a password" (actions/login signInWithPassword through the
  cookie client, links the player like the callback; same answer for unknown email and wrong password; 10 tries per
  10 min per IP and per email, lib/loginLimit allowPasswordTry). "Forgot it? Email me a sign-in link" goes back to the
  link. **For Builder:** in live Supabase Auth, confirm the Email provider allows password sign-in (default on) and set
  minimum password length to 8. e2e password-login.
- Not built: Google / Apple sign-in (Stephen chose password only for now).
- DONE 2026-12-12 (no migration): **Forgot password?** (Dave couldn't find a reset). On the sign-in page, under the
  password box and the link button. actions/login requestPasswordReset sends the same sign-in link (same neutral answer)
  and, for a player, sets app_metadata.password_reset_at on their auth user (lib/passwordReset). When a link signs them
  in within the hour (/auth/callback or /auth/confirm/complete, afterLinkSignIn), it clears that and goes to
  /me/password?reset=1, "Choose a new password" (with "Skip for now" and, after saving, "Go to the app"). The Supabase
  email template is unchanged. e2e password-login (the whole reset through Mailpit); unit test/confirm.test.ts.
- DONE (needs **0090_round_player_tees.sql**, for Builder): "Edit group" on the everyday card (components/
  RoundGroupEditor, actions/roundPlayers.ts). Anyone in the round, while it's being played: add a tour player (tour
  players) or a guest (up to 5), remove a player with their scores (asks "Remove X and their N scores?"; refused if a
  game has them in it; the last player can't leave), and each player's own tee (casual_round_players.tee_id, null =
  round tee). Mixed tees: course handicap from their own tee + (their par − group par) (lib/casualRound
  mixedTeeHandicap, WHS); the card, games and net use the group's holes; the league handicap / stats use the player's
  own tee (leagueHandicapServer). Before 0090 tee changes say it isn't on yet; add/remove still work. e2e round-group-edit.

## GolfCore import + duplicate merge: BUILT and APPLIED (0087, 2026-12-08)

- **Builder:** DONE (applied 2026-12-07 9:41 PM CT; scores, rounds, tees and holes checksums identical before and after; 19 → 14 courses). It added courses.golfcore_slug / golfcore_url and `merge_courses()`, then
  merges: #4 Lake → #3; #12, #7, #9 → #14 Hampton Cove Highlands (#9 Teal keeps its own stroke index); #8 → #13
  River (its tee gets "(old card)"). Tees are moved, not rounds, so signed scores don't change. A clashing tee
  name gets "(old import)". Renames #3/#14/#13 to "Goose Pond Colony – Lake", "Hampton Cove – Highlands",
  "Hampton Cove – River". Each merge is skipped if a row is already gone.
- **Review screen:** /admin/courses/golfcore (commissioner only; link on Admin › Courses). Search costs 1 lookup;
  open a result for a per-tee comparison. Nothing saves until ticked + "Save ticked changes". Protected tees (final
  event, signed tour card, finished everyday round) only get missing yards; use "Add GolfCore tees as new tees" for
  new numbers (old tee renamed "(old import)"). Par/SI differences are flagged and only applied if ticked. Audit row:
  entity course, action golfcore_import. Credit "Course data from GolfCore" on the review screen and the course
  finder once linked.
- Code: lib/golfCore.ts (server-only, GOLFCORE_API_KEY, GOLFCORE_FAKE=1 uses test/fixtures/golfcore.json),
  lib/golfCoreParse.ts (tested), lib/golfCoreServer.ts, actions/golfCore.ts, components/GolfCoreReview.tsx,
  e2e/golfcore.spec.ts. GolfCourseAPI stays as is (fallback).
- **Not yet tried against the real GolfCore API** (sandbox can't reach it). Built from the docs' fields; the parser
  looks for the list/object wherever it sits. If the first live search shows nothing, check the response shape.

## For Claude: GolfCore save can create duplicate "(old import)" tee names (2026-12-07)

- Stephen saved GolfCore data on Cherokee, Colonial and Goose Pond – Lake (9:44–9:47 PM CT; live API worked, no
  GolfCore errors in Vercel logs, scores unchanged). On Lake, the save renamed the existing "White" to
  "White (old import)" without checking for a name clash, so **Goose Pond – Lake now has two tees named
  "White (old import)"** (69.6/122, 1 round; 72.0/113, 2 rounds). Cause: `applyGolfCore` in
  `apps/web/src/actions/golfCore.ts` renames the clashing tee to `${clash.name} (old import)` without checking
  whether that name is already taken.
- **Stephen chose to leave those two tees as they are.** Don't rename them.
- **To build:** make the GolfCore save de-duplicate future renamed tee names the way `merge_courses()` in 0087 does
  ("X (old import) 2", then " 3", …).
- Course renames (name only, audit_log row with Stephen as actor): "Goose Pond Plantation - Goose Pond Plantation"
  → **"Goose Pond – Plantation"**; "Goose Pond Colony – Lake" → **"Goose Pond – Lake"** (en dash). Both are now in
  the "Goose Pond – X" format.

## For Claude: GolfCore review screen follow-ups from the read-only check (2026-12-07)

**DONE 2026-12-09 (Claude):** (a) tee names are compared with roman numerals closed up (lib/golfCoreParse compactRoman /
sameTeeName; new GolfCore tees are saved as "IV/V", not "I V / V"); (b) the old tee becomes "X (old import)", then " 2",
" 3" if taken (oldImportName), and "X (old import) 2" pairs with GolfCore's X. Highlands, Huntsville CC and The
Ledges can be saved now. Tests: test/golfCore.test.ts.

Builder checked the 11 courses not yet linked to GolfCore (read-only, nothing saved). Findings for you:

- **(a) Spaced roman numerals.** GolfCore names roman-numeral tees with spaces: "I I", "I I I", "I V", "V I",
  "I / I I", "I V / V". Ours are "II", "III", "IV", "VI", "I/II", "IV/V". The review screen matches names exactly
  (`matchTee` / the add-tee clash check in `lib/golfCoreParse.ts` and `actions/golfCore.ts`), so at **Huntsville
  Country Club** and **The Ledges** those tees show as unmatched. All of them actually match GolfCore exactly on
  rating, slope, par, SI and yards. **To build:** normalize tee names before matching (drop spaces inside roman
  numerals and around "/"), both when pairing stored tees and when checking for a name clash on add. Otherwise
  ticking a spaced GolfCore tee would add a duplicate.
- **(b) Highlands duplicate "(old import)".** On **Hampton Cove – Highlands**, adding GolfCore White would rename our
  "White" to "White (old import)", and a tee with that name already exists. This is the same bug as the Lake one
  above, so it needs the same dedupe fix (" 2", " 3"). **Highlands is left unsaved until that is fixed.**
  Also, "White (old import) 2" is never paired, because the suffix-stripping doesn't remove the " 2".
- **(c) Redstone.** On **The Links at Redstone – Warrior**, GolfCore's "Red" tee (gender none, probably women's) has
  a different stroke index from our Red. Our Red's SI matches GolfCore's men's tees. So the Warrior save is link
  plus yardage fills only, with no Red tees added. **The Links At Redstone – Patriot Course** has no GolfCore
  entry: GolfCore's Redstone card is Warrior's. Leave Patriot unlinked.
- **(d) Bulk save tonight.** Stephen ("Complete all") is saving these himself in the review screen: **Goose Pond –
  Plantation, Gunter's Landing, Joe Wheeler, Sunset Landing, Southern Gayles, Hampton Cove – River** (GolfCore
  `hampton-cove`, not `robert-trent-jones-hampton-cove`, which also lists a par-54 Short Course), and **Redstone
  Warrior** (link + yard fills, no Red tees). **Skipped:** Highlands (duplicate-name bug), Huntsville CC and The
  Ledges (roman-numeral matching), Patriot (no GolfCore entry). Already linked earlier: Cherokee Ridge, Colonial,
  Goose Pond – Lake. A pre-save snapshot is in `/workspace/snapshots/pre_golfcore_bulk.json` on Builder's box.
- **Warrior corrected from the official card (10:11 PM CT).** GolfCore's Warrior data was partly wrong: it added a stray "Blue" 73.1/131, gave two tees the same name "Blue", had wrong hole-4/hole-5 yards and slope 103 on Gold/Green, and gave the ladies' tees the men's stroke index. Builder corrected the tees added tonight to match Stephen's official Warrior scorecard (audit rows, actor Stephen). The stray Blue was deleted, and the missing Blue (W), Gold/Green (W) and Green (W) were added. The old Red tee (1 round) was not touched. Scores unchanged.
- **Warrior GPS made ready for Dave's round (Dec 9, 2026; written Dec 8 CT).** The Links at Redstone – Warrior (`c3a460ad…`) had full tees/pars/SI/yards (see above) but no map. Added directly in the database (audit rows, actor Stephen): map centre 34.692559, -86.66389; outlines imported the way "Bring in outlines from OpenStreetMap" does (37 greens, 18 bunkers, 9 water); tee and green points for all 18 holes (`confidence` medium, note "From the OpenStreetMap hole line"), each with USGS `elev_ft` (fetched one at a time, none null). **The OSM button can't do this course on its own:** Warrior and Patriot sit side by side and both draw hole lines 1–18, so every hole comes back "drawn twice". The Warrior lines were picked by matching OSM par to the card for all 18 holes (OSM ways 1583992348–1583992370); Patriot's lines (ways 15839944xx–15840606xx) were left out and Patriot still has no map. If Patriot is done later, place its points by hand or by those way ids. Hole 13's OSM line starts at a forward tee (318 yd vs 384+ on the card); the tee point is where OSM draws it. The old placeholder "Red" tee (72.0/113, 1 round, no yards) is not on the official card and was left alone. Snapshot: `/workspace/snapshots/pre_warrior_gps_ready.json` (box only).
  - Nothing in this change touches the live code, so no redeploy was needed.

- **USGA tees added and yardage fill (Dec 7, approved by Stephen).** At 10:35 PM CT Builder added the **14 USGA tees we lacked**, with 18 holes each (hole par and SI copied from an existing tee on the same course; audit rows, actor Stephen): Cherokee Blue (W), White (W), Gold (W), Red (W); Colonial Gold (W); Goose Pond – Plantation Black, Red, Red (W); Hampton Cove – Highlands Purple, Orange, Gold, White (W), Gold (W), Teal (W). **Yardage fill (about 10:40 PM CT, 2 GolfCore requests):** filled from GolfCore for **Cherokee Blue (W) 6410, White (W) 6020, Gold (W) 5544** and **Colonial Gold (W) 5663** (tee total and per-hole yards, audit rows). **Cherokee Red (W) yards filled (about 10:45 PM CT, Stephen: "Yes since men's reds are played"):** copied from **Cherokee's men's Red tee**, per-hole and tee total **5148** (yards only; pars, SI, rating, slope unchanged; one audit row, actor Stephen). GolfCore's women's Red was not used, because it lists the holes rotated by 9 (its front nine is our back nine, including pars). **Goose Pond – Plantation yards filled (Dec 8, 7:30 AM CT, from the official scorecard Stephen sent):** Black **6855**, Red **4520**, Red (W) **4520** (ladies' Red is identical to men's Red on the card), per-hole and tee total, yards only; one audit row per tee, actor Stephen, source "official scorecard from Stephen". The card confirmed GolfCore's Black hole sum of 6855; GolfCore's 6268 tee total was wrong. On the three filled tees our stored pars and stroke index match the card (the card uses one index for men and ladies). **Plantation Blue, White, Gold and Gold (W) updated to the card (Dec 8, about 7:35 AM CT, approved by Stephen):** Blue 6400 → **6401** (hole 9: 370 → 371), White 5765 → **5781** (holes 2, 9, 14, 16), Gold and Gold (W) 5260 → **5396** (holes 2, 9, 10, 14, 16); per-hole and tee total, yards only; one audit row per tee, actor Stephen, source "official scorecard from Stephen". Plantation's "White (old import)" tee was not in the approval and still has 5765. **Still empty:** Highlands Teal (W) (no such tee in GolfCore). Scores, rounds, points and events unchanged.
  - **Highlands Teal fixed:** rating/slope 72.0/113 → **65.0/120** (USGA men's; Stephen approved changing it despite the finalized May 2025 event). The stored May 2025 results, points and playing handicaps are unchanged. The live league handicap moved for 5 non-GHIN players: Brittain 20.6 → 21.1, Morgana 6.0 → 6.1, Gaspich 3.1 → 3.4, King 7.0 → 7.7, OBannon 7.0 → 9.0.
  - **Highlands women's tees** use the men's stroke index (there is no stored women's tee to copy from).
  - **Cherokee Blue (W):** USGA says par 73, but it is kept at **par 72** (matches its hole pars). GolfCore's women's Blue also has hole 9 as par 5.
  - **Colonial Red (W):** USGA says par 71, ours is **72**.
  - **Jeff Wolstenholme's league handicap −4 (2026-12-09, no migration; live data not checked from the sandbox).**
    Two likely causes fixed in lib/leagueHandicap.ts: rounds on a tee with the **72.0/113 placeholder** rating are no
    longer counted (listed under "Not counted" on the card), and a **9-hole-only course** now counts as 9 holes with
    the 9-hole rule (before, a 9-hole score against a 9-hole rating counted as a full 18-hole differential near 0).
    "Scores used" now shows each round's score, adjusted score and tee rating/slope. **Builder:** please open Jeff's
    player page › League handicap › Scores used, and report his new number and any line that still looks wrong.
    **Stephen (2026-12-09): skip checking it.** He will set Jeff's number by hand in Admin › Players for now (source
    GHIN hides the league number) and wait for GHIN/TheGrint to correct it.
  - **Stephen's future goal:** pull league handicaps from **GHIN or TheGrint** so they're correct ("We will need to get handicaps from Ghin or TheGrint at some point so they're correct").

## For Claude: GolfCore course import + duplicate merge (Stephen said "Do it", 2026-12-07)

Research by Grok Bot. Read-only: nothing in the app or database was changed, and no GolfCore key was created.
Stephen wants two things: (1) a **GolfCore course import that he reviews before it saves anything**, and
(2) a **cleanup of the duplicate course rows**. Build it, test it locally, and hand any migration to Builder.

### A. What's in the database now (live golf-format-club, checked 2026-12-07)
19 `courses` rows, but only about 12 real courses. "Fake rating" means every tee is **rating 72.0 / slope 113**. That
is the filler the Squabbit import writes when the export has no ratings (`actions/importSquabbit.ts`: "rating = par,
slope 113: not in the export"). **Rounds** = tour rounds on the course's tees. All of those rounds' groups are
**locked and signed** (`groups.locked`, `groups.signed_at`).

| # | Course (as stored) | course id | GolfCourseAPI match | Rating/slope | Hole yardages | Rounds |
|---|---|---|---|---|---|---|
| 1 | Cherokee Ridge Country Club | 87084dcd-d58c-4436-b8b7-81cc0b522f0d | yes | real 71.8/140 | yes | 4 |
| 2 | Colonial Golf Course | 033a8288-3182-4d03-a60d-e4fc7997ae16 | yes (rematched to Meridianville) | **fake 72.0/113** | **none** | 4 |
| 3 | Goose Pond Colony | e360e96d-2095-49d1-97bf-0d7e84807e6a | yes | real 69.6/122 | yes | 1 (Season Championship 2026, in progress) |
| 4 | Goose Pond Colony Resort- Lake Course | a8698cc2-176e-457c-b515-cb56636c83aa | no | **fake 72.0/113** | **none** | 2 |
| 5 | Goose Pond Plantation - Goose Pond Plantation | d17425a8-8c56-408d-8444-468d5dd2a850 | no | **fake 72.0/113** | **none** | 3 |
| 6 | Gunter's Landing Golf Club | bc0ddd0b-c323-493c-9ee8-30a49134a2c1 | no | **fake 72.0/113** | **none** | 4 |
| 7 | Hampton Cove Golf Course - Highlands | e52f357e-5b98-4222-9ec9-0cd73ec32b83 | no | **fake 72.0/113** | **none** | 2 |
| 8 | Hampton Cove- River Course | 61ae966e-3e22-42f5-be01-06176edc5a15 | no | **fake 72.0/113** | **none** | 2 |
| 9 | Highlands | 591656d0-0846-4e05-996b-e3fa8e76c218 | no | **fake 72.0/113** | **none** | 1 |
| 10 | Huntsville Country Club | 2251b7fd-ae40-40f2-b6ea-b3eb7c6eff5e | yes | real (10 tees) | yes | 0 |
| 11 | Joe Wheeler State Park Golf Club | 78921810-164f-4c82-8869-3a96a62b389a | no | **fake 72.0/113** | **none** | 1 |
| 12 | RTJ Golf Trail At Hampton Cove: Highlands Course | 31ed0252-20f9-45fb-ba1f-a6babb9c13e3 | no | **fake 72.0/113** | **none** | 3 |
| 13 | RTJ Golf Trail At Hampton Cove: River Course | d415c01d-6686-4f72-88d0-7257acd6b23a | no | **fake 72.0/113** | **none** | 1 |
| 14 | RTJ Hampton Cove Highlands | 5db1e249-8861-4619-86ba-6bc2ef127690 | no | real 70.9/130 | **none** | 1 (Season Championship 2026, in progress) |
| 15 | Southern Gayles Golf Club | 02f22cb1-9233-485c-b9cf-5264218c9e3b | yes | **fake 72.0/113** | yes | 2 |
| 16 | Sunset Landing | 11711246-4fbf-468b-8c6f-17a634e74dd1 | no | **fake 72.0/113** | **none** | 2 |
| 17 | The Ledges Country Club | bb035fb1-6921-4451-a291-ca1df523de50 | yes | real (13 tees) | yes | 0 |
| 18 | The Links at Redstone - Warrior | c3a460ad-6053-48a7-b18e-308017f6d96c | no | **fake 72.0/113** | **none** | 1 |
| 19 | The Links At Redstone – Patriot Course | 5a8da837-d531-4502-8f20-c48bc077bd16 | yes | real (9 tees) | yes | 0 |

- **Fake 72.0/113 ratings: 13 rows.** #2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 15, 16, 18.
- **No hole yardages: 13 rows.** #2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 16, 18.
- Hole maps: `course_features` has 0 rows for every course. Only #4 has `course_points` (36 GPS points) and an
  `osm_relation` (3303849).

**Duplicate groups** (same course under different names):
1. **Goose Pond Colony (Lake):** keep **#3 Goose Pond Colony** `e360e96d-…` (real rating, yardages, gcapi match).
   Duplicate: **#4 Goose Pond Colony Resort- Lake Course** `a8698cc2-…`. Their par/stroke-index lists are identical.
   #4 holds the 36 map points and the OSM relation, so move those to #3.
2. **Hampton Cove Highlands:** keep **#14 RTJ Hampton Cove Highlands** `5db1e249-…` (real 70.9/130, matches
   GolfCore White M 70.9/130). Duplicates: **#12** `31ed0252-…` and **#7** `e52f357e-…`, both fake 72.0/113. All
   three have the same par/SI. **Needs Stephen's answer:** **#9 "Highlands"** `591656d0-…` (Teal tee) has the same
   pars but a **different stroke index** (11,17,9,13,1,7,… vs 5,15,17,9,7,1,…). It may be a women's SI or a
   different course. Don't merge it automatically.
3. **Hampton Cove River: do not merge without Stephen.** **#8 Hampton Cove- River Course** `61ae966e-…` and **#13
   RTJ Golf Trail At Hampton Cove: River Course** `d415c01d-…` have the same pars but **different stroke indexes**.
   GolfCore's River layout matches #13's SI (3,17,9,13,1,15,…), not #8's (11,17,15,5,1,13,…).
- Not duplicates: Warrior (#18) and Patriot (#19) are different courses. Plantation (#5) is separate from Lake.

### B. GolfCore API (free source for scorecards)
- Base URL `https://api.golfcore.org/v1`. Auth: `Authorization: Bearer <key>`. Keys start `gc_live_`. The REST API
  has required a key since Dec 4, 2026.
- `GET /courses?q=&country=us&region=Alabama&city=&near=lat,lng&radius=&coverage=&limit=&offset=`. This is search and
  returns course summaries.
- `GET /courses/{slug}`. One course with its scorecard.
- `GET /usage`. This month's usage for the key's account.
- Spec: https://www.golfcore.org/openapi.json
- Response fields:
  - Summary: `slug`, `name`, `url` (public course page, e.g. https://www.golfcore.org/courses/sunset-landing-gc/,
    **use this for the credit link**), `city`, `region`, `lat`, `lng`, `hole_count`, `par_total`, `coverage`
    {contours, traced, scorecard, rated, wind}.
  - Detail adds `layouts[]`: `name`, `par`, `yards`, `holes[]` (the reference card), `tees[]`.
  - `tees[]`: `name`, `gender` ("M"/"F"/null; one tee name can appear twice, once per gender), `yards` (total),
    `par`, `rating`, `slope`.
  - Tee `holes[]`: `position`, `par`, `stroke_index`, `yards`. An empty list means no tee-specific hole data, so fall
    back to the layout's `holes[]`.
  - Any value can be null. Never fill a null with a guess.
- The keyless MCP server at `https://mcp.golfcore.org/mcp` (tool `search`, `scope: "scorecards"` or `"slug"`) returns
  the same layouts, tees and holes. That is how this research read GolfCore without signing up. Use the REST API with
  the key in the app.
- **Free tier:** 500 requests/month, up to 10 a minute. Starter is $10/mo and Pro $50/mo. Filling about 13 courses
  takes roughly 30 calls.
- **Terms** (API Service Schedule): the free data may be stored and shown inside our own app and used to score
  events, **"with attribution to GolfCore and a link to the source course page."** It may not be resold or
  redistributed. So show "Course data from GolfCore" linking to that course's `url` wherever imported data appears
  (course page, scorecard, tee picker). Store `slug` + `url` per course so the link can be shown. Hole GPS shapes
  cost extra ($5 per course per month, on paid plans). Don't buy them: OpenStreetMap already has outlines for most
  local courses, for free.
- **Key:** env var `GOLFCORE_API_KEY` (server only). **Done (Dec 7, 2026):** the free key "Huntsville Golf Tour"
  (account stephen@golfformatclub.com, Free plan, 500 req/month, 10 req/min) is set in Vercel blues-web for
  Production and Preview as a sensitive variable. It's checked and works (`GET /v1/usage` returns 200). Send it as
  `Authorization: Bearer <key>` to https://api.golfcore.org/v1, with a User-Agent naming the product.

**GolfCore vs stored data** (checked by par/SI list):

| Stored course | GolfCore slug | Match | GolfCore rating/slope for the stored tee |
|---|---|---|---|
| Sunset Landing (Blue) | sunset-landing-gc | par + SI identical | Blue M 69.7/114 |
| Colonial (White) | colonial-gc | identical | White M 68.7/116 |
| Gunter's Landing (Red) | gunter-s-landing | identical | Red M 65.9/122 (Red F 71.3/127) |
| Joe Wheeler (White) | the-general-golf-course-at-joe-wheeler-state-park | identical | White M 70/114 |
| Southern Gayles (White) | southern-gayles-gc | identical | White M 68/108 |
| Goose Pond Lake #3/#4 (White) | goose-pond-colony | identical | White M 69.6/122 (same as #3 already) |
| Goose Pond Plantation (White) | goose-pond-plantation | identical | White M 68.1/114 |
| Highlands #7/#12/#14 (White) | hampton-cove-golf-course-highlands-course | identical | White M 70.9/130 (same as #14) |
| "Highlands" #9 (Teal) | same | pars same, **SI differs** | flag |
| River #13 | robert-trent-jones-hampton-cove (layout "Robert Trent Jones - Hampton Cove") | identical | White M 70.2/130 |
| River #8 | same | pars same, **SI differs** | flag |
| Redstone Warrior (Red) | the-links-at-redstone | par + SI identical | has yardages |
| **Redstone Patriot** (#19) | none | **GolfCore has no Patriot layout** (only Warrior's card) | — |
| Cherokee Ridge (Blue) | cherokee-ridge-country-club | identical | Blue M 71.8/140 (same as stored) |

**Redstone Patriot gap:** GolfCore lists only one "The Links at Redstone" layout, and its card is Warrior's. Patriot
already has real ratings and yardages from GolfCourseAPI (gcapi 41jtcawd), so it needs nothing. Don't map it to
GolfCore's Redstone entry.

### C. Requirements for the GolfCore import
1. Key from `GOLFCORE_API_KEY`, server-side only. Never log it, commit it, or send it to the browser. If it's
   missing, hide the GolfCore option and keep GolfCourseAPI working.
2. **Commissioner-only admin review screen.** Fetch a GolfCore course, match it to a stored course (suggest a slug,
   and let the commissioner confirm it), and show a **stored-vs-GolfCore diff per tee**: tee name/gender, rating,
   slope, total yards, and hole-by-hole par, stroke index and yards. Nothing is written until the commissioner ticks
   what to apply and presses Save. Log it in `audit_log`.
3. **Never change locked/signed cards or final events.** There is **no saved rating on cards**. Only
   `group_players.index_snapshot` and `playing_handicap` are stored. The league handicap
   (`lib/leagueHandicap.ts` / `leagueHandicapServer.ts`) reads the **live `tees.rating`/`tees.slope`**, and net
   scoring uses the live tee. All groups on the placeholder courses are locked and signed, and nearly all their
   events are final. So changing a tee's rating, slope, par or SI would change past results. Rule:
   - If a tee is used by any round whose groups are locked/signed or whose event is final, the import **must not
     update that tee's rating/slope/par/SI in place**.
   - Instead, add the GolfCore values as a **new tee** on the same course (for future rounds), or ask Stephen. Filling
     a **null** hole yardage is fine, because yardage doesn't affect scoring. Say on the review screen which tees are
     protected and why.
4. **Par/SI mismatches are flagged, never auto-applied.** Show the holes that differ. The commissioner decides.
5. **GolfCourseAPI stays as the fallback** (`lib/golfCourseApi.ts`, `GOLFCOURSE_API_KEY`). The course library keeps
   using it. GolfCore is an extra source, mainly for the courses GolfCourseAPI couldn't match (9 library entries are
   "no_match").
6. Save the GolfCore `slug`/`url` for attribution. That needs a small migration (e.g. `courses.golfcore_slug`,
   `courses.golfcore_url`), which Builder runs.

### D. Requirements for the duplicate merge (migration for Builder)
- Follow the pattern of `0048_merge_players.sql`: one transaction, catalog-driven FK discovery, audit row,
  service-role only.
- **Rounds point at `tees`, not `courses`.** So merge by **moving the duplicate's tees to the kept course**
  (`update tees set course_id = keep`), which keeps every round on its own tee. Don't repoint rounds to a different
  tee: that would change rating and SI for signed cards. If the same tee name exists on both, rename the moved one
  (e.g. "White (Lake)").
- Repoint every other FK to courses, then delete the duplicate course row:
  - `course_points` (PK course_id,hole,kind: skip rows that clash), `course_features`, `hole_notes` (PK
    player,course,hole), `course_favorites` (PK player,course), `course_library` (ON DELETE SET NULL: repoint it or
    the link is lost), `club_weekly_games`.
  - `tees` is ON DELETE CASCADE, so a course deleted before its tees move would try to delete tees, and
    `rounds.tee_id` (RESTRICT) would block it.
  - Copy `lat`/`lon`/`osm_relation`/`gcapi_id`/`city` to the kept course when the kept one lacks them (#4 has the
    OSM relation and points).
  - `match_results.course` is plain text, not an FK. Leave it unless Stephen wants names tidied.
- Proposed pairs: Lake #4 → #3. Highlands #12 → #14 and #7 → #14. **Ask Stephen** about "Highlands" #9 and the two
  River rows #8/#13 before merging them.
- Give Builder a **preview SELECT** of every affected row (tees moved, rounds per tee, points/features/library/
  favorites counts, the course row to delete) before running it. Make the migration idempotent.

### E. Getting a GolfCore key (for Stephen; nobody has signed up)
https://www.golfcore.org/developers/keys/ → "Get a key" → https://platform.golfcore.app (redirects to `/sign-in`, and
`/sign-up` shows the same panel). The panel offers:
- "Email or Phone": enter an email and it sends **a sign-in link to your email** (a magic link), or a phone number
  and it sends a text code.
- "Continue with Google", "Continue with Apple", "Continue with Facebook".
- "Continue as guest".

There's no password. No captcha widget was found in the page or its scripts. After signing in: accept the API terms
and create a key. The Free plan (500 requests/month) is set up automatically, with no card, and the secret is shown
once. Then Builder puts it in Vercel as `GOLFCORE_API_KEY`.

## For Claude: login "Could not send the link" after a deploy (2026-12-07)

- **What happened:** at 9:27 PM CT, Mike's `POST /login` failed with `Failed to find Server Action "40dcffe9…"`.
  His browser still had the login page from the 9:19 PM production deploy, and a docs-only push had redeployed
  production at 9:23 PM. The login form's `catch` then showed "Could not send the link. Try again." Supabase Auth
  and Resend were fine: Terry's sign-in link was delivered at 9:28 PM.
- **DONE 2026-12-08** (shows the refresh message). Was: in `apps/web/src/app/login/LoginForm.tsx` (the `catch` in `onSubmit`), check whether the error
  message contains "Failed to find Server Action". If it does, show **"The site was updated. Please refresh and try
  again"**, or reload the page automatically (`window.location.reload()`). Keep the current message for other errors.
- **Skew Protection:** not available. The golf-format-club team is on the **Hobby** plan, and Skew Protection is
  Pro/Enterprise only (Pro is $20/month). The API returns 404 "Skew Protection not found". Not upgraded.
- **Ignored Build Step (set 2026-12-07, 9:33 PM CT; old value: none):**
  `b=${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}; git cat-file -e "$b^{commit}" 2>/dev/null || exit 1; git diff --quiet $b HEAD -- :/apps/web :/packages :/package.json :/pnpm-lock.yaml :/pnpm-workspace.yaml :/tsconfig.base.json`
  It compares against the last successful deployment when Vercel provides it. It builds if `apps/web`, `packages/*`
  or the root workspace files changed, and skips if only `docs/`, `supabase/` or `.github/` changed. If the previous
  commit can't be found, it builds. To revert, clear the Ignored Build Step.

## The person you're working with
One of the tour's three commissioners. Not a programmer: explain in plain language, keep
replies short, and ask before anything that changes scope. They work about 15 minutes a day
and want token use kept low — do ONE roadmap step per session, no subagents unless asked,
no per-step reviewer (one review per batch).

## Each session
1. Read `docs/ROADMAP.md`; take the next unticked step in the current batch.
2. Build it test-first where it has logic; run only the tests for what you changed, plus
   typecheck. Run the full suites at batch review, not every day.
3. Commit, push to `claude/golf-league-app-jftcbi`, tick the step in `docs/ROADMAP.md`,
   and tell the commissioner in a few lines what changed and what is next.
4. If a step turns out bigger than one short session, split it in the roadmap and stop at a
   working point.

## The code
- pnpm monorepo. `packages/scoring`: pure TypeScript golf rules (no React/Next/Supabase).
  `apps/web`: Next.js 15 (App Router) + Tailwind + Supabase. Migrations in `supabase/migrations`
  (0001–0017; add new numbered files, never edit old ones). Profile photos live in the
  `player_photos` table (small JPEGs, no client access), served by `/photo/<id>` to signed-in players.
- Design: `docs/superpowers/specs/2026-11-15-huntsville-golf-tour-design.md`.
  Deploy guide: `docs/RUNBOOK.md`. Open small items: `docs/KNOWN-ISSUES.md`.
- Brand artwork: `apps/web/public/brand/` (see Brand in the roadmap). Season posters (the
  look to follow): `docs/brand/`.

## Where Batch 1 left off (2026-11-20, steps 1–14 done; step 15 deploy is next, planned for January)
- **Look:** poster style (Anton headlines `.display`, Oswald labels `.eyebrow`, gold
  `.text-gold-grad`, `.ribbon`, `.row-card`, `.card-dark`, `.btn-red`, `.btn-gold`; all in
  `src/app/globals.css`). Restyled pages are listed in `src/lib/darkPages.ts`; everything else
  (admin pages) still sits on a light card. Leaderboard and bracket were restyled in 13a and the
  scorecard (`/c`, `/c/[code]`) in 13b: tap targets kept at 56 px; when scoring, each name sits above
  its − score + row so long names fit. When you
  restyle a page, add it there.
- **Reusable pieces:** `Avatar` (photo or initials), `LogoTile` (event logo framed gold/red),
  `EventRowCard`, `Icon`; `src/lib/eventCards.ts` (rows, logos by name, ribbon text, courses
  in round order); `src/lib/champions.ts` (2026 champions typed in from the poster;
  `defendingChampion`); `src/lib/reminders.ts` (scheduled + Send now, rounds and matches).
- **Event setup checklist (step 9):** `src/lib/eventSetup.ts` (steps, done/current/to do; match play adds
  "Close the play-in and draw the bracket"), shown by `SetupSteps` at the top of the admin event page.
  Step 10: `NextStepBox` above it — the next step as a button; while the event is in progress, live counts
  for the round being played (`src/lib/eventDay.ts`, service-role read of groups; `LiveRefresh` every 30 s).
- **Pairings (step 11):** `pairGroups` in `src/lib/groups.ts` (handicap / balanced / random, even group sizes);
  "Make groups" box in `TeeSheetEditor` (replaced the old Auto-group button; opener e2e updated).
- **Start times (step 12):** `src/lib/startTimes.ts`; "Start times" box in `TeeSheetEditor` (tee times or shotgun);
  Make groups and Add group follow it; the opener e2e sets 08:00 there.
- **Pairing rules (11b):** `pairing_rules` table (0013; service role only, one rule per pair, smaller id
  first), `src/actions/pairingRules.ts`, `PairingRules` box on the round groups page; `applyPairingRules`
  in `src/lib/groups.ts` swaps players (similar handicaps first) after pairing and reports unmet rules.
- **Champions / standings (11c):** `pairGroups(..., { first })` puts past champions (names in
  `src/lib/champions.ts` matched to player names) in the first group(s). Rounds after the first:
  `standingsBefore` (`src/lib/roundStandings.ts`) totals earlier rounds; `standingsTeeOrder` +
  `standingsGroups` put leaders last (full last group), ties first in, last out by previous card signed time.
- **Reminders:** `events.reminder_mode`/`reminder_time`; `/api/cron/reminders` (CRON_SECRET)
  is called every 15 min by Supabase pg_cron once deployed (RUNBOOK part 3). Admin event page
  has the Reminders box.
- **Commissioner preferences learned:** likes the poster look; wants things lined up and
  tidy; logos small and framed, not big white blocks; multi-day events may use 2–3 courses;
  "Who's next?" ribbon once all dates are set; prefers choice (auto vs manual) for anything
  automatic. Always send phone-sized screenshots of what changed.

## Screenshots for the commissioner (how it was done)
- Start the local database (Commands below), write a throwaway spec in `apps/web/e2e/zz-*.spec.ts`
  that inserts demo data with `adminClient()` and signs in with `phoneAs(browser, baseURL,
  'player03@example.test')`, take `page.screenshot({ fullPage: true })` after adding the style
  `nav[aria-label="Primary"] { position: static !important; }` (so the tab bar does not cover
  content), run `E2E_RESET=1 pnpm e2e zz-name`, then delete the spec. Save pictures in the
  session scratchpad and send them with SendUserFile.
- Emails: render with a throwaway vitest file that writes the HTML, open it in Chromium.
- If docker says it cannot connect: `pkill dockerd; pkill containerd; rm -f /var/run/docker.pid
  /var/run/docker.sock; dockerd >/tmp/dockerd.log 2>&1 &` and wait for `docker ps`.
- Stop the database when done: `npx -y supabase@2 stop`.

## Conventions that must hold
- Server actions return `ActionResult` with stable codes (`src/lib/actionResult.ts`,
  `actionCodes.ts`); user-facing errors are returned, never thrown.
- `requireUser` / `requireCommissioner` run first and outside `toResult`; privileged writes use
  the service-role admin client only after that check; commissioner decisions write `audit_log`.
- Never `select *` on `groups` or `players` with a user client (column-restricted).
- All times shown or entered are America/Chicago (`src/lib/time.ts`).
- Handicaps: index-based by default (`formatHandicap` for display, plus handicaps show as "+1").
- Mobile-first, 44px tap targets. `/c/*` scorecard pages render without the account tab bar.
- Secrets: never write a key into a file, test, log, or command. `GOLFCOURSE_API_KEY` is read
  server-side only; in this workspace the network proxy injects the real key for
  api.golfcourseapi.com (use the placeholder `proxy-injected`). Free plan: about 35 calls a day.

## Commands
- Unit tests: `pnpm test` (or `pnpm -F web test <file>` / `pnpm -F @hgt/scoring test`).
- Typecheck: `pnpm -r typecheck`. Build: `pnpm -F web build`.
- Local database (needed for integration, pgTAP and e2e only):
  `rm -f /var/run/docker.pid; dockerd >/tmp/dockerd.log 2>&1 &` then wait ~15 s, then
  `export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io` and
  `npx -y supabase@2 start -x studio,imgproxy,edge-runtime,logflare,vector,supabase-pooler,storage-api,postgres-meta`
  (retry once if the database is not ready).
- Integration: `pnpm -F web test:int`. Database tests: `npx -y supabase@2 test db`.
  Rehearsal in a phone-sized browser: `E2E_RESET=1 pnpm e2e` (Chromium is pre-installed;
  never run `playwright install`).
- Some form tests are slow under load and can fail once; rerun before treating it as a bug.

## Live site (deployed 2026-12-01) — see docs/DEPLOY-CHECKLIST.md
- **https://huntsville.golfformatclub.com** (Vercel project `blues-web`, deploys `claude/golf-league-app-jftcbi`
  on every push). The previous address **https://blues-web.vercel.app** still works. Supabase project
  `golf-format-club` (East US, Free). Email from noreply@golfformatclub.com via Resend (app +
  Supabase SMTP). Reminder timer pg_cron `hgt-reminders`.
- Domain `golfformatclub.com` (Cloudflare); product name "Golf Format Club" (not used in the app yet).
- **Step E item 1 (custom app domain, 2026-12-02) — done.** `huntsville.golfformatclub.com` is on
  Vercel project `blues-web`, with Cloudflare CNAME `huntsville` → `297261f4fabfa4e6.vercel-dns-017.com`
  (DNS only). HTTPS serves the app with a valid Let's Encrypt certificate. `APP_URL` is
  `https://huntsville.golfformatclub.com` on production and preview; production was redeployed and
  is READY. pg_cron `hgt-reminders` now calls `https://huntsville.golfformatclub.com/api/cron/reminders`
  (headers/secret unchanged). Supabase Auth Site URL is the new host; redirect URLs `/auth/callback`
  and `/auth/confirm` are saved for both the new host and `blues-web.vercel.app` (dashboard).
- The workspace network allows huntsville.golfformatclub.com and blues-web.vercel.app: a session can
  curl/screenshot the live site.
- A second helper, the commissioner's "Builder" bot, has access to Vercel and Supabase and runs the
  live database changes. It also pushes to the same branch: always `git pull` before starting.
- Small open item: rotate the Resend key once (DEPLOY-CHECKLIST step B).
- Never ask for keys in chat; they are typed into Vercel/Supabase by the commissioner or Builder.

## Where Batch 2 is (2026-12-01) — DONE (review 2026-12-01)
Done: log out button; sign-in confirm page (Builder); page frame follows in-app navigation (fixed
white-on-white on admin pages) + `e2e/contrast.spec.ts` sweep of every page; step 1 36-hole Total
leaderboard (`src/lib/eventBoard.ts`, `EventLive.tsx`); step 2 Stableford and step 3 Quota
(`packages/scoring/src/stableford.ts`; events.scoring 'strokes'|'stableford'|'quota' and
events.stableford_points = the points table for both; round/Total boards, scorecard points,
finalize in `src/lib/pointsCore.ts`); step 4 Teams (`teams`, `team_members`, events.team_size;
`src/lib/teams.ts`, `src/actions/teams.ts`, `TeamsEditor`, page `/admin/events/[id]/teams`) and 4b
partner picks (`partner_requests`, events.partner_choice; `PartnerPicker` on the event page;
"Players' picks" draw).

**Step 5a done:** `bestBallLeaderboard` and `teamAwardPoints` in `packages/scoring/src/teams.ts`;
migration 0018 (scoring 'best_ball', events.scores_per_hole 1|2, events.team_points 'average'|'full');
event form settings; finalize in `src/lib/pointsCore.ts` ranks teams over every stroke round (a team's
players may be in different groups; a hole counts once every player still in has a score) and awards
players. Tests: `test/teams.test.ts` (scoring), `test/integration/bestBall.int.test.ts`, `e2e/best-ball.spec.ts`.
**Step 5b done:** for 'best_ball' `getRoundLeaderboard` returns one row per team (`src/lib/teamBoard.ts`,
playerId = team id, `members`, `handicaps` "9,14"); the Total tab reuses `eventBoard` with those rows.
`TeamAvatars`/`TeamName` (`src/components/TeamAvatars.tsx`) on both boards. e2e: `e2e/best-ball.spec.ts`.
**Step 6 done, shamble:** scoring 'shamble' (migration 0019); `shambleLeaderboard` in `packages/scoring/src/teams.ts`
(each player's Stableford points per hole, best N count, most points wins); same team board (Pts column),
finalize and Average/Full as best ball; scorecard shows each player's own points. Net % = the event's Allowance %.
Not built: the hole-by-hole points grid (1-9, OUT, 10-18, IN) from the other app (roadmap 15b, later).
**Step 7 done:** events.club_limit (0020); `src/lib/clubRule.ts` text, `ClubRuleNote` on the event page, tee sheet,
scorecard (`/c/[code]`, which now also shows "Blue tees · Course"); tee-sheet email row. e2e `club-limit.spec.ts`
(group codes use `CODE_ALPHABET`: no L, I, O, 0, 1).
**Step 8a done (team match play):** commissioner's answers 2026-12-01: format changes per event, bracket only
(no play-in), teams of 2 (sometimes 4), points like shamble. events.team_match (0021) 'best_ball'|'scramble'|'alt_shot'.
Bracket entrants are TEAM ids (`drawTeamBracket` in `src/actions/bracket.ts`); `getBracketView` gives `teamMatch`,
`teamMembers`, team names in `names`, `mine` = viewer's team. `enterMatchResult` (any match play) + `awardForfeit`
share `manualResult`. `closePlayIn` and `createMatchCard` refuse team events ('team_event') until 8b.
Finalize: `computeAwards` uses `teamAwardPoints` for team brackets. Setup checklist: "Make the teams", "Draw the
bracket from the teams". Tests: `test/integration/teamBracket.int.test.ts`, `e2e/team-match.spec.ts`.
**Step 8b done:** best-ball team match cards. `createMatchCard` puts both teams' players on one card (any
member can start it; emails "all players"); `loadCard` gives `event.sides` (`matchSides` in `src/lib/cardData.ts`,
players ordered by team); `liveMatch` with `sides` → `liveTeamMatch` (each side's best net, `fourBallStrokes`
full/off-the-low across all four; a hole counts once all four scored); finalize records the winning TEAM id; attest
= any player on the other side (signing.ts, Sign.tsx).
**Step 8c done:** scramble / alternate shot (commissioner 2026-12-01: method customizable per event, strokes follow
Match strokes, 2-person only). `teamHandicap` in `packages/scoring/src/teamHandicap.ts`; events.team_hcp_method/pct1/pct2
(0022, null = format default). `loadCard` sets `side.teamHandicap`; the team's score is on its FIRST player by name
(`teamScorer`); `scoreRows` shows one row per team on the card; `liveTeamMatch` one-ball path uses `matchStrokes`
between the team handicaps. Tests: `test/teamHandicap.test.ts`, scorecardView, teamBracket.int, `e2e/team-match.spec.ts`.
**Step 9a done (pods):** commissioner 2026-12-01: pod sizes vary (4, 6, 8), ties go head to head, more than two is
the commissioner's call (playoff or horse race), usually 7 advance NFL-style (1st seed bye); all customizable.
events.bracket_type 'single'|'pods', events.pod_advance; tables pods, pod_members (tie_order), pod_matches
(winner | halved, score, group_id for 9c) — 0023. `podStandings`/`roundRobin` in `packages/scoring/src/pods.ts`;
`dealPods` in `src/lib/pods.ts`; actions `src/actions/pods.ts` (drawPods, setPodResult, setPodTieOrder, getPodsView);
pages `/admin/events/[id]/pods` (PodsAdmin) and `/events/[id]/pods`. closePlayIn refuses pods events.
**Step 9b done:** seeding (commissioner 2026-12-01): pod winners by points, then runners-up by points, ...;
editable by the commissioner before the draw. `podSeeds` (packages/scoring pods.ts) + `seededBracket` (bracket.ts;
`drawBracket` = shuffle + seededBracket). `drawPodKnockout(eventId, seeds)` in `src/actions/bracket.ts` (all pod
results in, exactly pod_advance seeds); pods lock once a bracket exists. `getBracketView` gives `pods`, `seeds`
(seed numbers shown on the bracket). Season points: unchanged bracket finish (non-advancers 0).
**Step 9c done:** `createPodMatchCard` (bracket.ts) makes a two-player match card linked by pod_matches.group_id
(play-in tee, optional date, code emailed); `loadCard` sets `event.allowHalve` for pod cards (`isPodCard`) so
`liveMatch` halves after 18 (no extra holes) and halved cards can be signed; `finalizeForGroup` → `finalizePodCard`
writes winner/score or halved; reopening clears it (refused once the knockout is drawn). Pods page: Start match card
(`PodStartCard`), code for the two players and commissioners, live "X 1 UP thru 3". Tests: pods.int, `e2e/pods.spec.ts`.
**Step 10 done:** `copyEvent` (src/actions/events.ts) with `eventCopy`/`COPY_COLUMNS` in `src/lib/eventCopy.ts` — add any NEW
event setting column to COPY_COLUMNS. `CopyEvent` box at the bottom of the admin event page. e2e `copy-event.spec.ts`.
**Step 11 done (waitlist):** commissioner 2026-12-01: auto move-up first in line, only until registration closes, commissioner
may go over. 0024: events.field_limit; registrations.status adds 'waitlist', status_changed_at (order), promoted_at,
promotion_emailed. Triggers do the rules: `registrations_capacity` (a signed-in player's own 'registered' becomes
'waitlist' when full; service role is not limited), `promote_waitlist` on a drop-out or higher limit while published.
`notifyPromotions` (src/lib/waitlist.ts) emails moved-up players after withdraw / admin change / event save. Waitlisted
rows are never 'registered', so every field count is unchanged. Tests: `supabase/tests/field_limit.test.sql`, `e2e/waitlist.spec.ts`.
Note: run `supabase test db` on a freshly reset database (e2e leftovers can fail other db tests).
**Step 12 done:** commissioner 2026-12-01: override is a handicap INDEX; unsigned cards update. 0025 handicap_overrides
(service role only). `withEventIndexes` (src/lib/handicapOverrides.ts) swaps the index in sendTeeSheet, createMatchCard,
createPodMatchCard; `setHandicapOverride` (src/actions/handicapOverrides.ts) saves/clears, recalculates unsigned locked-in
cards, audits. `HandicapOverrides` box on the admin event page. Tests: handicapOverrides.int, `e2e/handicap-override.spec.ts`.
**Step 13 done:** page `/admin/events/[id]/rounds/[roundId]/scores` (ScoreSheet); `adminSaveCardScores` (signing.ts) saves only
changed boxes through admin_edit_score (audit entity 'score', after.group_id). e2e `score-sheet.spec.ts`. No migration.
**Step 14 done:** `/admin/events/[id]/rounds/[roundId]/print?sheet=tee|cards|checkin` (PrintButton → window.print()); print CSS at the
end of globals.css (`.no-print`, `.print-page` page breaks; header/tab bar hidden). `src/lib/printSheets.ts`. e2e `print.spec.ts` (saves PDFs with SHOT_DIR).
**Step 15b done:** BoardRow.holePoints + RoundLeaderboard.parPoints (leaderboard.ts; shamble via teamBoardRows); `HolePointsGrid`
(tap-to-open row in Live.tsx), `src/lib/holePoints.ts` (pointsTone, nines). e2e `hole-points.spec.ts` + shamble tap in best-ball.spec.
**Form change (commissioner 2026-12-01):** "Individual or teams" + "Players per team" + "Let players pick their partner"
are on the event form (events.team_size, events.partner_choice; schema teamSize/partnerChoice). Teams → Scoring offers only
best ball / shamble, match play shows "Team format"; Individual → only individual formats. A team format needs a team size.
The Teams page (making the teams after sign-up) is reached by "Make the teams", shown only for team events.
Fixed a random-draw flake in `e2e/team-match.spec.ts` (team names can show twice); one later unexplained failure did not repeat in 11 runs.

**Original plan for step 5:** a team format using the event's saved teams. Plan:
- Scoring choice "Best ball" on stroke events (add 'best_ball' to events.scoring in a new migration
  0018; keep Stableford/quota as is). Setting: scores that count per hole, 1 or 2
  (new column, e.g. events.scores_per_hole int default 1). Net or gross from the event's handicap
  mode and allowance %.
- Team score per hole = sum of the best N net (or gross) scores of the team's players on that hole;
  rank teams by total to par (fewest strokes). Pure function in packages/scoring (with tests),
  then the round and Total leaderboards show teams ("Smith/Edwards", both handicaps "9,14"),
  and finalize awards season points to each player using the team rule in
  `docs/formats/shamble.md` (Average = the average of the places the team covers; Full = the
  team place's points; ties as written there). Add the Average/Full choice to the event.
- Players still score on their own cards (groups); a team's players may be in the same group.
- Then step 6 (shamble) reuses this: Stableford points from each counting score, N scores per hole,
  4-club rule; the tour's settings and a real result to check against are in docs/formats/shamble.md.

## Batch 3 (Ryder Cup first; rules in docs/formats/ryder-cup.md) — next: step 8, TV leaderboard
**Step 1 done:** events.format may be 'ryder_cup' (schema enum; event_type set to 'ryder_cup', gross); 0026 adds
rc_red_captain, rc_blue_captain, rc_first_pick, rc_points_per_point, rc_winner_bonus. Form: "Ryder Cup: Red v Blue" box
(EventForm gets `players` = the roster). Code that branches on format === 'match_play' treats ryder_cup like stroke for
now (leaderboards, rounds); steps 3–5 replace that. e2e `ryder-cup.spec.ts`.
**Step 2 done:** 0027 ryder_picks (event, player, team, pick_no; captains pick 0; unique pick numbers). `snakeTeam`,
`draftState` in packages/scoring/src/ryderCup.ts; actions `src/actions/ryderDraft.ts` (startDraft: registration closed,
captains registered, even field; makePick: captain on the clock or a commissioner; undoLastPick; getDraftView — names
from public_players, index via service role). Page `/events/[id]/draft` (DraftRoom, polls 5 s). In seed data players 1–3
are commissioners (can pick for any team). Tests: ryderDraft.int, `e2e/ryder-cup.spec.ts`.
**Step 3 done:** commissioner 2026-12-01: the field is a multiple of 4 (startDraft enforces). 0028 ryder_lineups (slot,
first_a/b = first-pick team, second_a/b = other team; second_a plays first_a in singles; group_id). `lineupState` in
ryderCup.ts; actions `src/actions/ryderLineups.ts` (submitLineup, undoLineup, makeRyderGroups → round 1 groups in slot
order, players first_a, first_b, second_a, second_b; getLineupView). Page `/events/[id]/lineups`. The event page hides the
stroke Leaderboard for Ryder Cups. Tests: ryderDraft.int (draft + lineups), `e2e/ryder-cup.spec.ts`.
**Step 4 done:** `ryderSegments(holes, scores, lineup)` (ryderCup.ts): four 6-hole gross matches, early wins ("4&2"), level = ½.
`loadCard` sets `event.ryder` (red/blue pairs, singles as [red, blue]) from ryder_lineups by group_id and rc_first_pick;
Red's pair first on the card. `cardCompletion` for ryder cards = all four segments decided. `RyderPanel` on the scorecard
(team tag on each player). Tests: ryderCup.test (scoring), ryderDraft.int (card + completion), `e2e/ryder-cup.spec.ts`.
**Step 5 done:** `ryderTotals`, `ryderAwards` (ryderCup.ts); `loadRyderBoard` (src/lib/ryderBoard.ts) builds every tee
time's segments from ryder_lineups + scores; page `/events/[id]/ryder` (RyderBoardLive, 20 s). 0029 events.rc_playoff_winner
(tie = chipping playoff, `setPlayoffWinner`). Finalize: `computeAwards` → `ryderAwardsFor` (all cards signed + decided; tie
needs the playoff winner). Tests: ryderCup.test, ryderDraft.int (board + points), `e2e/ryder-cup.spec.ts`.
**Step 6 done (chat):** 0030 chat_messages (author null = automatic 'auto' posts, soft delete), chat_reactions (5 emojis,
`src/lib/chat.ts`), chat_reads (unread dot). Actions `src/actions/chat.ts` (getChat, postMessage 6/min, deleteMessage,
toggleReaction, markChatRead, chatHasNew); page `/chat` (ChatRoom, 10 s); Chat tab + dot in TabBar (checks every minute).
Automatic posts via `postAuto` (src/lib/chatPosts.ts, best effort): own sign-up (registration.ts), tee sheet sent
(teeSheet.ts), first finalize with the podium (points.ts). e2e `chat.spec.ts`. Ideas for later: roadmap 6b.
**Step 7a done (follows):** commissioner 2026-12-01 wants all of: leaderboard pins (7b), Following on Me, chat news (7c),
visible followers; suggestions from groups, home club, teams, events. 0031 follows (everyone reads; own writes via
service role). `src/actions/follows.ts` (follow/unfollow, getFollowInfo, getMyFollows: standing + next event, suggestions
via `suggestPeople` in src/lib/suggestions.ts). FollowButton on `/standings/[playerId]` and Me. e2e `follows.spec.ts`.
**Step 7b done:** Round/Event leaderboards carry `following` (viewer's followees); `FollowingStrip` + ★ via `isFollowed`
(src/lib/followStrip.ts; teams count when any member is followed) in Live.tsx and EventLive.tsx. No migration.
**Step 7c done:** 0032 chat_messages.for_player_id (private; RLS) + dedupe_key (unique) + kind 'follow'. `src/lib/followNotes.ts`:
noteFollowers (one row per follower, upsert ignore duplicates), noteRoundFinished (signing.ts after lock), noteMatchWon
(bracketCore finalize, pod card, bracket manualResult, pods setPodResult), bigHole (scorecard.ts saveScores), sign-ups
(registration.ts). Chat shows them as "Following · only you see this"; chatHasNew counts own notes. Tests:
followNotes.int, teamBracket.int (match note), `e2e/chat.spec.ts`. Ryder Cup segment wins are not notes yet.

**Step 8 done:** 0033 tv_links (event_id, token; service role only). `src/actions/tv.ts` setTvLink (commissioner; new
token = old link stops). `TvLink` box on the admin event page (not match play / Ryder Cup). `/tv/[token]` is public
(publicPaths) with no header (layout.tsx); `getTvBoard` in leaderboard.ts reads via the admin client: Total for 2+
stroke rounds, else the round. TvBoardLive refreshes every 30 s and scrolls when the list is long. e2e `tv.spec.ts`.

**Step 9 (Batch 3 review) done:** all suites pass (typecheck, build, unit 742, integration, database 12 files incl. new
`supabase/tests/batch3_privacy.test.sql`, phone rehearsal 43). Fix: `toggleReaction` only on a message the player can
see (not deleted, not someone else's private note) — test in followNotes.int. Minor items in KNOWN-ISSUES. No migration.

**Batch 4 step 1 done:** 0034 events.playoff_winner_id + `self_signup_event()`: players' own registration writes skip
championship events; `register`/`withdraw` check `championshipQualifiers` (src/lib/championship.ts, top 8 with ties over
the season's final non-championship events) and write with the service role. `applyPlayoff`/`tiedLeaders` in pointsCore
(championship only; finalize needs the winner). `setChampionshipPlayoff` (src/actions/championship.ts), `ChampionshipPlayoff`
box on the admin event page, note + winner line on the event page. Tests: championship.int, supabase/tests/championship.test.sql,
e2e championship.spec.ts. 
**Batch 4 step 2 done:** 0035 rounds.ctp_holes + ctp_marks (group_id, hole → player, inches; service role only).
`src/lib/closestPin.ts` (formatDistance, ctpLeaders: shortest wins, equal → entered first, roundLeaders). `saveClosest` in
scorecard.ts (scorer device, unsigned card, a ctp hole, a player in the group); GroupView.ctp; `ClosestPinPanel` on the card.
`setCtpHoles` (src/actions/closestPin.ts) + `CtpHoles` on the admin round page (stroke rounds; winners so far). Event page
"Closest to the pin" list. Tests: closestPin unit, e2e closest-pin.spec.ts, batch3_privacy (ctp_marks). 
**Batch 4 step 3 done:** 0036 registrations.flight ('A'–'D'); players' insert grant limited to (event_id, player_id, status).
`src/lib/flights.ts` (flightRows re-places a flight from overall positions; flightsInUse). `setFlights` (src/actions/flights.ts,
individual stroke events only, logs changes) + `FlightsAdmin` on the admin event page. RoundLeaderboard/EventLeaderboard.flights
(empty for teams); `FlightTabs` in Live.tsx/EventLive.tsx; flight letter in the event page field list. Tests: flights unit,
supabase/tests/flights.test.sql, e2e flights.spec.ts. 
**Batch 4 step 4 done:** 0037 site_settings (one row; public_watch, service role only). `src/lib/watch.ts` watchOpen.
`getWatchRound`/`getWatchEvent` (leaderboard.ts) and `getWatchStandings` (points.ts) check it and read with the service
role (photoVersion 0). Pages `/watch`, `/watch/[id]` (Live/EventLive with `watch`: poll only, ☆ via
`src/lib/watchFollows.ts` localStorage), `/watch/[id]/tee-sheet` (shared `src/components/TeeSheetView.tsx`),
`/watch/standings` (StandingsTable `watch`: no links). `/watch` public in publicPaths; noindex metadata. `setPublicWatch`
(src/actions/watch.ts) + `WatchSwitch` on /admin. e2e watch.spec.ts. 
**Batch 4 step 4b done:** 0038 spectators (email, name, user_id) + spectator_follows (service role only).
`requestSpectatorLink` (login.ts; roster emails just get the player link; shared `sendLink`), and `requestSignInLink`
also sends to spectator emails. Callbacks (/auth/callback, /auth/confirm/complete) try `linkSpectatorByEmail`
(src/lib/spectators.ts) after the player link fails → /watch. `requireUser` sends spectators to /watch. Watch pages:
`WatchAccountBar`, `/watch/join`; `useWatchFollows(account)` saves via `setSpectatorFollow` (src/actions/watch.ts).
Sign-out form `next=/watch`. Admin: `SpectatorList` + `removeSpectator` (deletes the auth user). e2e spectator-account.spec.ts.

**Batch 4 step 5 done:** 0039 players.email nullable + check (commissioner needs an email). playerSchema: email blank → null,
handicapIndex nullable (no source without an index); savePlayer maps a duplicate email to a clear error. `getMailer()` wraps
every mailer in `skipNoAddress` (no address → no send). PlayersAdmin shows "No email (can't sign in)". If that person had a
spectator account with the same email, their next sign-in links the player (player first) and the spectator row is unused.
Tests: players/mailer unit, supabase/tests/players_email.test.sql, e2e no-email-player.spec.ts (cleans up its players).

**Batch 4 step 6a done:** 0040 events.source ('squabbit' | 'sheet'). `src/lib/squabbitCsv.ts` (parseSquabbit: title/date,
players, result tables, rounds → groups (course, tee time, par, SI) → cards (tee, index, format row playing handicap,
gross); detectHandicapMode), `src/lib/nameMatch.ts` (suggestPlayer). `src/actions/importSquabbit.ts`: previewSquabbit,
importSquabbit (Strokeplay only for now; course/tee matched by names + holes or created with rating = par, slope 113;
groups locked after scores; no-score cards WD; computeAwards + replaceAwards, status final, no postAuto), deleteImportedEvent,
addSeason. Page /admin/import (+ Admin link). Checked by hand: the app's places and points match the commissioner's 2024
Masters and 2024 Open standings exactly (default FedEx 500 table, ties averaged). Tests: squabbitCsv unit,
importSquabbit.int, e2e import-squabbit.spec.ts. 
**Batch 4 step 6b done:** 0041 scores_per_hole 1–4 (leaderboard.ts and pointsCore read up to 4). `src/lib/squabbitTeams.ts`:
teamsFromTable, tablePlacings, individualPlacings, withoutGuests, tableOddities, cardRule (strokes net/gross or a Stableford
table read off the cards; 95% of holes must fit). importSquabbit: plan() → best_ball (LIV: all scores) / shamble (points) /
quota (team quota) / stableford (individual); teams + members from Squabbit's table; team places checked against Squabbit's
table (falls back to it); individual `order` 'app' | 'squabbit'; `guests`. Checked on the real files (local only): every
stroke/team event 2023–2026 imports; 2024 and 2025 per-event points match the commissioner's standings where checked.

**Batch 4 step 7a done:** 0042 rounds.cancelled_at/change_note, events.cancelled_at/cancel_reason/notice/notice_at.
`src/actions/eventChanges.ts` (commissioner only): moveRound (date or null = TBA), changeRoundCourse (refused once scores exist),
moveTeeTimes (per-player email with new and old time), setRoundCancelled (not the last round; not once final), setEventCancelled,
setEventNotice; tell() = postAuto + email (best effort, needs APP_URL). Cancelled rounds left out of pointsCore.strokePlacings,
leaderboards, TV and watch; a cancelled event blocks sign-ups, status changes and finalize. UI: `EventChanges.tsx` ("Changes &
weather" on the admin event page); event page shows Notice, round changes, "Date to be announced", Cancelled; event cards show a
Cancelled/Postponed badge. Tests: eventChanges.int, e2e event-changes.spec.ts.

**Batch 4 step 7b done:** 0043 rounds.holes_counted int[] / suspended_at, groups.play_date (make-up day; select granted),
registrations.wd_points ('none' | 'last') / wd_note, scores_suspended_guard (HGSUS; saveScores returns SC.suspended and the
phone queue keeps the scores). `src/lib/roundHoles.ts` (countedScores, holesToFinish, holesLabel, holesEveryoneFinished);
pointsCore and leaderboard count only holes_counted (strokes still by the 18-hole stroke index); 'last' WDs are placed behind
every finisher (individual formats). `src/actions/weatherChanges.ts`: shortenRound (locks the cards), replayRound,
setPlaySuspended, withdrawPlayer (chat only), addMakeupGroup (new code, emailed). Shared helpers moved to
`src/lib/eventChangeCore.ts`. UI: Rain / storm, Make-up group, Withdraw a player in "Changes & weather"; leaderboard banners;
tee sheet shows make-up groups. Tests: roundHoles unit, weatherChanges.int, supabase/tests/weather.test.sql, e2e weather.spec.ts.

**Batch 4 step 6c done:** 0044 match_results (one row per imported match: round, stage pod/playoff, pod, players,
winner/halved/forfeit, day, course; players read, service role writes), teams.score, events.played_on.
`src/lib/squabbitMatches.ts` (matchesOf: cards pair in order per group, leftover W/L paired as forfeits, a blank/blank
match decided from the table total; playoffStart; podsOf), `src/lib/teamCup.ts` (CupSheet, cupEvent, cupAwards).
importSquabbit: kindOf 'match' | 'cup' | 'stroke'; importResults (no rounds; points from individualPlacings of the
Matchplay table, or 150/50 by cup score); previewSquabbit(csv, sheet?) and importSquabbit({ sheet, cupScores, cupPoints }).
Import page: "Team cup sheet". Event page: `ImportedResults` (cup score and teams; match play places and matches).
Checked on the real files (local only): all five match play events match the standings exactly.
Tests: squabbitMatches unit, importSquabbit.int (match play, sheet), supabase/tests/past_matches.test.sql, e2e import-cups.spec.ts.

**Batch 4 step 6d done:** 0045 events.points_multiplier (2 = double), events.individual_points (numeric[]; team events,
LIV style), events.no_points, team_points 'winners_share' (@hgt/scoring teamAwardPoints: the winning team shares 1st and
2nd, others full). `src/lib/pointsOptions.ts` (withPointsOptions, parsePointsList) used by pointsCore.computeAwards and the
importer; `src/actions/pointsOptions.ts` + `PointsOptions.tsx` ("Points options" on the admin event page).
`src/lib/placesList.ts` (parsePlaces). Import: order 'list' (places typed in, cards kept), sheet kind 'places' (no file),
multiplier / individual / noPoints. Event pages show places-only events like match play. The per-event choices that
reproduce the standings are in docs/past-seasons.md (Import guide). Tests: placesList unit, scoring teams (winners share),
importSquabbit.int (double + LIV, places sheet, typed places), e2e points-options.spec.ts.

**Batch 4 step 8 (first fix):** "By standings" team draw: `drawByStandings` in `src/lib/teams.ts` (snake draft from season
points before this event; teams of 2 pair 1st with last; no-points players last by handicap; a short team sits mid-table).
Teams page passes each player's season points; TeamsEditor shows them. No database change. Tests: teamsStandings unit,
e2e teams.spec.ts.

**Batch 4 step 8 (trial fixes):** globals.css makes date / datetime-local / time inputs fit on iPhone Safari
(appearance none, min-width 0, value left-aligned; Safari itself is not in the test browsers, so check on a phone).
CourseLookupPanel: one tap per tee ("Add" / "✓ Added"); CourseForm.addLookedUp saves at once unless the tee has lookup
issues, and a new course stays on the page (history.replaceState to /admin/courses/<id>) so the lookup keeps its results.
Tests: courseLookupUi (one-tap flow), e2e form-fields.spec.ts.

**Batch 4 step 8 (trial fixes, part 2):** 0046 events.max_score_kind ('fixed' | 'gross' | 'net') / max_score_value;
`src/lib/maxScore.ts` (maxScoreOf, maxOnHole, maxScoreLabel): the phone stepper caps at it, saveScores lowers a higher
score to it, adminEditScore / adminSaveCardScores refuse above it; EventForm "Max score per hole"; event page fact.
Leaderboard rows carry `card` (gross by hole) and `playedWith`; RoundLeaderboard `pars`; `ScoreCardGrid` opens on tap.
Events page `?season=` with `SeasonSelect`. PlayersAdmin edits in place. Tests: maxScore unit, leaderboard unit,
e2e max-score.spec.ts, past-rounds.spec.ts.

**Batch 4 step 9 (so far):** `src/lib/csv.ts` (toCsv), `src/lib/recordsExport.ts` + `/admin/export/[kind]` (points,
scores, matches, cups, players; commissioner only) and the page Admin > Download records; docs/SWITCH-OVER.md. Batch 4
review fixes listed in docs/KNOWN-ISSUES.md. No database change. Waiting: the 2026 Season Championship results (GolfXI).

**Cup matches (0047):** `cup_matches` (event, label, segment, side_a/side_b player ids, points, note; side_a = first
team). `src/lib/cupMatches.ts` (parseCupMatches, cupMatchesText), `src/actions/cupMatches.ts` (setCupMatches: names
matched to each side's team, total checked against the score), `CupMatchesAdmin.tsx` on imported cups' admin page,
ImportedResults lists them. Paste texts for 2022/2024/2025/2026 in docs/past-seasons.md (checked locally: all names
found, all totals match). Tests: cupMatches unit, importSquabbit.int, e2e cup-matches.spec.ts.

**Merge players (0048):** `merge_players(keep, drop, actor)` (service role): moves every foreign key to players (found
from the catalog, so new tables are covered), the cup_matches arrays and the sign-in, then removes the duplicate; any
clash refuses all. groups_scorer_change allows it on signed cards (hgt.allow_locked_edit). `mergePlayers` action and
the "Same person as another player?" box on Admin > Players (★ = same last name, first name or nickname alike).
`nameMatch.sameFirstName` knows common nicknames (Dave = David …). Tests: merge_players.test.sql, nicknames unit,
e2e merge-players.spec.ts.

**Net without a tee sheet (fix):** handicaps were only locked in when the tee sheet was sent, so scores typed on the
score sheet first were net = gross. `src/lib/handicapSnapshot.ts` lockInHandicaps (same rule as the tee sheet: event
override first, this course, allowance, basis; already-locked players untouched) now runs before adminSaveCardScores /
adminEditScore; the admin round page shows "N players without a handicap" with a Lock in handicaps button
(lockRoundHandicaps). No database change. Test: e2e net-handicaps.spec.ts.

**Session end 2026-12-03 — where things stand:** all work committed on `claude/golf-league-app-jftcbi` and live at
https://huntsville.golfformatclub.com (old blues-web.vercel.app still works). Migrations through 0047 applied on live;
0048 (merge players) was given to Builder (check "Applied on live" before assuming). The commissioner is importing
2023–2026 on the live site with docs/past-seasons.md (Import guide, 2023 places, Hackers Cup teams and match texts).
The real Squabbit CSVs and standings PDFs were only in the old session's scratchpad (not in the repo: they hold emails
and phones); ask the commissioner to upload again if needed. Next: import the 2026 Season Championship (GolfXI results
after Dec 6; a places list via "My own sheet" works if there are no cards), then Batch 5 (ask for the order).

**Finger signature (2026-12-06):** `signatures.ink` (0051) holds the drawn signature as a short path string
(`M x,y L x,y…` on a 600×200 box, checked in lib/signatureInk.ts). signCard needs PIN + ink; the ink is saved after the
sign_card RPC (best effort), so signing still works before 0051 is applied, just without the picture. cardData reads ink
separately and falls back. Pad: components/SignaturePad.tsx. Admin "sign for" has no ink. Tests: signatureInk, signing
(unit + int), e2e opener.spec.ts.

**Nassau (2026-12-06, 0052):** events.nassau_mode/nassau_type ('match'|'pool')/nassau_cents, registrations.in_nassau.
Scoring: packages/scoring/src/nassau.ts (nassauMatch, nassauPool). lib/skins.ts now has sideGameRounds() (cards per
round, shared by skins and Nassau) and playerNames(). lib/nassau.ts, actions/nassau.ts, NassauAdmin, NassauBoard;
SkinsOptIn takes game="nassau". Pages read the columns separately, so nothing breaks before 0052. Tests: scoring
nassau.test.ts, e2e nassau.spec.ts. scorecardUi.test.tsx now draws a signature before Sign (fix after 0051).

**Calcutta (2026-12-06, 0053):** events.calcutta_mode ('off'|'live'; 'silent' and 'auction' reserved for the next
two steps), calcutta_places (% per place, adds to 100), calcutta_cuts ([{name,pct}] off the top, at most 50% in all);
table calcutta_lots (event, player, buyer player or typed name, price, half_back), service role only. Scoring:
packages/scoring/src/calcutta.ts (calcuttaResult, halfBack; tied players share the places they cover). Payouts use
strokePlacings, so they show once every card is signed (and the playoff for the Championship). lib/calcutta.ts,
actions/calcutta.ts (setCalcutta, saveLot), CalcuttaAdmin, CalcuttaBoard; lib/money.ts holds dollars() so client
components don't pull server code through lib/skins. Individual stroke-play events only. Test: e2e calcutta.spec.ts.

**Calcutta silent bids (2026-12-06, 0054):** calcutta_mode 'silent' with calcutta_bid_deadline (typed in Central),
calcutta_min_bid_cents, calcutta_raise_cents, calcutta_closed_at; table calcutta_bids (unique event+player+amount
blocks equal bids). placeBid (any tour player, while open; must beat high + raise), closeBidding (commissioner).
lib/calcutta closeSilent() is idempotent (sets closed_at where null, then writes high bids to calcutta_lots);
closeIfDue() runs on the event and admin pages, so the deadline closes bidding on the next view. A new future
deadline reopens. Players see high amounts only, the commissioner sees bidders. Component CalcuttaBids. Test: e2e
calcutta-silent.spec.ts. Flaky under a full unit run (passes alone): eventForm.test.tsx "Cancel closes the confirm step".

**Calcutta live in the app (2026-12-06, 0055):** calcutta_mode 'auction'; events.calcutta_up_player_id/up_since.
Actions putUp (clears earlier bids on that player), endUp(sold|pass), placeBid (only on the player up now), and
auctionState (polled every 2 s by lib/useAuction.ts while the page is visible; no Supabase realtime). Components:
Auctioneer (admin), CalcuttaLive (event page, until everyone is sold; then CalcuttaBoard). Everyone sees the high
bidder's name (a live room). Mode buttons are now Off / In person / Silent bids / Live in the app. Test: e2e
calcutta-live.spec.ts.

**Member/guest (2026-12-06, 0056):** a stroke-play best-ball event with teams of 2 plus events.mg_match_holes
(6/9/18; null = off), mg_format ('four_ball' only so far; 'scramble'/'alt_shot' reserved: they need one score per
team on the card), mg_winner_team_id (shoot-out winner, typed); teams.flight; table mg_matches (round, segment,
team_a, team_b; players can read non-draft). Scoring: packages/scoring/src/memberGuest.ts (roundRobinSlots — pods.ts
already has roundRobin —, segmentHoles, fourBallMatch, flightTable). lib/memberGuest.ts, actions/memberGuest.ts
(setMemberGuest, setTeamFlights incl. auto by team handicap = the two indexes added, makeSchedule, setMgWinner),
admin page /admin/events/[id]/member-guest (link under Teams), MemberGuestBoard on the event page. Matches are worked
out from the cards whoever the teams were grouped with. Remaking teams (TeamsEditor recreates them) clears flights and
the schedule. Guests: players without email. Test: e2e member-guest.spec.ts.

**Member/guest formats (2026-12-06, 0057):** mg_format adds 'shamble' (scored like four-ball). 'scramble' and
'alt_shot' are live: cardData builds sides for a best-ball stroke card when mg_format is one-ball (matchSides with
anyCount), with the team handicap (event team_hcp_* else DEFAULT_TEAM_HCP); oneBall() now allows 1+ sides, so
scoreRows shows one row per team (held on the alphabetically first member's row); cardCompletion only needs the team
rows. Matches: oneBallMatch (difference of team handicaps). Known gap: the event's best-ball leaderboard and season
points still read those rows as individual scores (scorer's own handicap, partner blank) — for one-ball member/guest
events the flight tables are the result; suggest "no season points" on such events. Tests: e2e member-guest.spec.ts
(2 tests). Note: opener.spec.ts needs a freshly reset database (run it alone or first).

Pace of play (Batch 5 step 5, migration 0058_pace): events.pace_minutes (target for 18, default 255 = 4:15, 2:00–7:00).
Page /events/[id]/pace (dark page, anyone signed in; "Pace of play" button on the event page while in progress;
refreshes every 30 s): an 18-tile course map with each group's tee-time chip on the hole it is playing, plus a list.
lib/pace.ts pacePosition (tested): hole k due at tee + k × target/18; behind = the larger of how late the last
finished hole came in and how overdue the next one is; under 5 min on pace (green), 5–14 behind (amber), 15+ slow
(red). A hole counts as finished when everyone in the group keeping a score has one on it; its time is the score's
client_ts (if not in the future) else created_at. Shotgun starts follow start_hole. The commissioner sets the target on
the page (actions/pace.ts setPace, audit logged). Tests: test/pace.test.ts, e2e pace.spec.ts.

Pace by player (migration 0059_pace_history): Admin → Pace by player (/admin/pace) lists every player's average round
time over the last 12 months against each event's target, slowest first. Server-only SQL function group_finish_times(since)
gives each timed group's finish (a score's time = earlier of client_ts and created_at, so corrections don't move it);
lib/playerPace.ts scales 9-hole rounds to 18, skips incomplete cards and times outside 1:30–8:00, and everyone in a
group shares its time (lib/paceHistory.ts, tested). Slow = 15+ min over on average across 2+ rounds. On the round groups
page slow players get a "slow" tag, "Keep slow players apart" (on by default when 2+ are in the field) adds keep-apart
rules to Make groups, and a group with 2+ slow players is flagged. Tests: test/paceHistory.test.ts, e2e pace-players.spec.ts.

Course map (Batch 6 step 1, migration 0060_course_map): Admin › Courses › (course) › "Course map". Satellite imagery is
USGS The National Map (USGSImageryOnly tiles, public domain, US only; native zoom stops at 16, so closer zooms are
stretched), drawn with Leaflet. Pick a hole, Place tee / Place green, tap the map: actions/courseMap.ts setCoursePoint
saves the point (course_points: one tee and one green per hole) with its elevation from the USGS Elevation Point
Query Service (lib/elevation.ts; null if USGS is down, then "Look up missing elevations"). A course with no centre
first asks for the phone's location or typed coordinates. The hole list shows yards on the map (lib/geo.ts
yardsBetween), tee and green elevation, the change and "plays like" (1 yard per 3 feet, playsLike). Credit line:
"© OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI". The migration loads Goose Pond Lake from Builder's hand match
(OSM relation 3303849; medium-confidence holes show "check"); it uses the existing course named like "Goose Pond …
Lake", or adds "Goose Pond – Lake Course" with no tees (add them in Admin › Courses). Hole yardage per tee is not stored
yet. Tests: test/geo.test.ts, e2e course-map.spec.ts. The cloud workspace now allows basemap.nationalmap.gov and
epqs.nationalmap.gov for tests.

GPS on the scorecard (Batch 6 step 2, no migration): openGroup adds GroupView.gps (the round's course map, by hole;
empty without one, so the box is hidden). components/HoleGps.tsx under the hole header: "GPS distance to the green"
turns on watchPosition (remembered on the phone, localStorage hgt_gps); shows yards to the middle of the green, "plays
like" and GPS accuracy; over 700 yds away it says "Not on hole N yet" with tee-to-green. lib/geo.ts gpsReading guesses
the phone's height along the tee-to-green line (works offline, phone GPS heights are poor). Middle of the green only:
front/back need the green outlines (OSM) or two more taps per hole; not built. Credit line in the box. Tests:
test/geo.test.ts, e2e gps.spec.ts. Known flaky under full-run load: courseForm.test.tsx "Cancel closes the confirm step".

Everyday rounds (Batch 6 step 3, migration 0061_everyday_rounds): Me › "Start a round" / "My rounds" (/rounds,
/rounds/new, /rounds/[id], dark pages). Any tour course with tees; 18, front 9 or back 9; me plus up to 3 tour players
or typed guests. Tables casual_rounds, casual_round_players (course handicap locked in at the start: index × slope / 113
+ rating − par, half for 9; guests none), casual_scores; RLS on, no policies: actions/rounds.ts (startRound,
saveRoundScores, finishRound/reopen, deleteRound by the starter) and lib/casualRoundServer.ts check the player is in the
round. Card (components/CasualCard.tsx): one hole at a time, GPS, +/−, totals with net; scores go through the same
offline queue as the tour card (localStorage hgt_queue_round_<id>); any tour player in the round can keep score, the page
refreshes every 30 s. On 9 holes strokes go to the hardest of the nine (lib/casualRound.ts rankIn). Players can't add
courses (commissioner only). Tests: test/casualRound.test.ts, e2e everyday-round.spec.ts. Course map loader moved to
lib/courseGeo.ts.

League handicap (Batch 6 step 4, no migration; commissioner chose the name "League handicap", 3 rounds minimum, 9-hole
rounds count): computed on each page load, not stored. Math in lib/leagueHandicap.ts (WHS: differential = (adjusted
gross − rating) × 113 / slope; net double bogey cap per hole, par + 5 before a handicap; best 8 of the last 20 with the
WHS table below 20; 9 holes use half the rating, plus expected 9 = 0.52 × handicap + 1.2, or two 9s in a row are added
together before a handicap). Not done: soft/hard caps, exceptional scores, PCC. Loader lib/leagueHandicapServer.ts:
tour stroke rounds in stroke events (not draft; card signed, locked or event final; not shamble or member/guest
scramble/alt shot; all 18 or a full front/back 9) plus finished everyday rounds. Only for players whose source isn't
GHIN. Shown on Me ("League handicap 4.6" or "after N more rounds") and on My rounds (card with "Scores used", ★ =
counted; each everyday round shows its Diff). Not used yet for event or everyday-round course handicaps (ask the
commissioner if wanted). Tests: test/leagueHandicap.test.ts, e2e league-handicap.spec.ts.

Weather (Batch 6 step 5, migration 0062_round_weather: rounds.weather, casual_rounds.weather jsonb; the commissioner
wanted all four places and saved weather). lib/weather.ts (pure, tested with real NWS fixtures in test/fixtures):
parse NWS hourly forecast / station observations and Open-Meteo, summarize, wording. lib/weatherServer.ts: forecastHours
(NWS points → forecastHourly, cached 30 min via fetch revalidate; Open-Meteo backup), playedWeather (NWS nearest station
observations, kept ~a week; Open-Meteo backup), teeLocation (courses.lat/lon from the course map, else Huntsville with a
note), saveDueRoundWeather (tour rounds played in the last 6 days: window first tee time → last + 5 h; run on the event
page and after the 15-minute cron), saveCasualRoundWeather (on Finish via after(), and when a finished round is opened),
weatherNowAtTee. Shown: event page WeatherBox (forecast within 7 days, "Forecast closer to the day" up to 30 days,
"Played in" once saved), tour and everyday scorecards WeatherNowLine (only on the day of play, not on signed cards),
Start a round (server action courseForecast), tee-sheet email "Forecast" row. Reading weather before 0062 is applied is
harmless (errors ignored). Tests set WEATHER_FAKE=1 (vitest configs, playwright webServer): fixed fake data, no network.
Open-Meteo's free tier is non-commercial and its daily limit was used up from the cloud workspace (shared IP); the cloud
workspace now allows api.weather.gov and api.open-meteo.com. Tests: test/weather.test.ts, e2e weather-forecast.spec.ts.

Stats (Batch 6 step 6, migration 0063_hole_stats: casual_scores putts, fairway hit/left/right, penalties, sand, up_down;
commissioner chose all four stats, everyday rounds only, a My stats page). Card: components/HoleStatsPanel.tsx under
your own row only ("My stats", needs a score first; fairway on par 4/5; Up & down only when the green was missed).
Stats travel with the score in the offline queue (ScoreEntry.stats); actions/rounds.ts saveRoundScores writes stats
only for the signed-in player's own row, and a score from another phone leaves saved stats alone. Math in
lib/golfStats.ts (GIR = score − putts ≤ par − 2; per-18 rates; scrambling = up & down on missed greens; sand saves;
trend = last 5 vs the 15 before, to par per 18); loader lib/golfStatsServer.ts reuses handicapRounds (same rounds as
the league handicap). Page /stats (dark), linked from Me. Tests: test/golfStats.test.ts, e2e stats.spec.ts.

## Database changes on the live site
Every file in `supabase/migrations` must be run on the live Supabase (SQL Editor, in order) when it
is added; the builder runs them. Applied on live so far: 0001–0013 (first setup), 0014 Stableford,
0015 quota, 0016 teams, 0017 partner picks (Supabase's advisor warns that partner_pick_allowed is a
security-definer function callable by signed-in users: expected, same as the other visibility helpers),
0018 best ball, 0019 shamble, 0020 club limit, 0021 team match, 0022 team handicap, 0023 pods, 0024 field limit, 0025 handicap overrides, 0026 Ryder Cup, 0027 Ryder draft, 0028 Ryder lineups, 0029 Ryder playoff, 0030 chat, 0031 follows, 0032 follow notes, 0033 TV link, 0034 Championship, 0035 closest pin, 0036 flights, 0037 watch, 0038 spectators, 0039 players without email, 0040 imported events, 0041 all scores count, 0042 event changes, 0043 weather and withdrawals, 0044 past matches, 0045 points options, 0046 max score, 0047 cup matches, 0048 merge players, 0049 skins, 0050 best round only, 0051 signature ink, 0052 Nassau, 0053 Calcutta, 0054 Calcutta silent bids, 0055 Calcutta live in the app, 0056 member/guest, 0057 member/guest formats, 0058 pace, 0059 pace history, 0060 course map, 0061 everyday rounds, 0062 round weather, 0063 hole stats, 0064 open sign-up, 0065 clubs, 0066 feed, 0067 app style, 0068 round games, 0069 skins game, 0070 nassau game, 0071 best ball game, 0072 scramble game, 0073 wolf game, 0074 vegas game, 0075 shamble game, 0076 trophy shares, 0077 score entry, 0078 hole map, 0079 course finder, 0080 goals, 0081 course library, 0082 clear wrong course match (20261207175001), 0083 apple style (20261207195520), 0084 round reactions (20261207230854), 0085 group reactions (20261207232645), 0086 club weekly games (20261208005850). Update this line after each one.

## Waiting on the commissioners
- More event logos (only Masters, Huntsville Open, Hackers Cup are cut from the poster; others
  use the flag). Past champions beyond 2026 go in `src/lib/champions.ts`.
- At deploy: `CRON_SECRET` in Vercel and the pg_cron setup in Supabase (RUNBOOK).
- Deploying for the trial (roadmap step 15, planned for January).
- Checking the seeded FedExCup points table against the PGA Tour's published one.
- Regenerating the GolfCourseAPI key (it appeared in a screenshot) and putting the new one in
  the hosting settings at deploy time.
- Feedback from the other two commissioners, if any.

**Session 2026-12-03 (later) — Batch 5 step 1, skins:** migration `0049_skins.sql` (events.skins_mode/skins_carry/
skins_buy_in_cents, registrations.in_skins). Math in `packages/scoring/src/skins.ts` (skinsResult: single low wins,
ties carry or wash, waiting holes until final, pot = buy-in x players split per skin won, rain-shortened holes);
loader `apps/web/src/lib/skins.ts` (eventSkins; round final = event final or every group locked); actions
`src/actions/skins.ts` (setSkins commissioner + audit, setOwnSkins while sign-up open); components SkinsAdmin (admin
event page, individual stroke play, not imported/final), SkinsOptIn and SkinsBoard (event page). Tests:
scoring skins.test.ts, e2e skins.spec.ts. The 2026 Championship: the commissioner enters it by hand (keeps the
Round 1 test event). Next: ask the commissioner which Batch 5 step is next (Nassau, Calcutta, member/guest, pace map,
AI recaps, GHIN).

**Best round only (2026-12-03, migration 0050):** events.best_round_only. Commissioner switch "Which rounds count" on the
admin event page (stroke events with 2+ rounds; BestRoundOnly component, actions/bestRound.ts, audited). eventBoard(...,
bestOnly) ranks by each row's best finished round to par (a round in play counts only until one is finished; row.best =
counting round index, shown in gold, "Best" column). strokePlacings uses the best finished round's to par (points
formats: most points); one finished round is enough to be placed. Read through bestRoundOnly() so pages work before
0050 is on the database. For the Season Kick-off (format changes year to year). Tests: eventBoard.test.ts,
integration/bestRound.int.test.ts, e2e best-round.spec.ts.

**Best round only on imported and final events (2026-12-03):** The switch was hidden for imported events (`source`) and
for any final event, and setBestRoundOnly refused a final event and did not re-award points. Imported past events are
almost always already final. The switch now shows for stroke events with 2+ rounds even when imported or final
(Season Kick-off Scramble and other multi-round past events). The leaderboard always reads the flag and ranks from
the stored scores. For a final event, saving also runs the existing finalizeEvent Recalculate path (non-override
points_awards replaced from computeAwards / strokePlacings, which honors best_round_only and the event's points
options; override rows kept). If that recalc fails, the flag is put back. In-progress events are still awarded only
when finalized. Some imports stored Squabbit or typed-sheet places when the app could not match "better of two
rounds" (or the commissioner chose Squabbit's table, e.g. 2026 Huntsville Open storm). Toggling overwrites those
imported non-override awards with the app's scoring of the cards. Turning the switch back off does not restore the
original imported rows; it awards from the cards with all rounds added up. Builder must not flip the switch on any
live event. Do not change event data as part of a migration or handoff.


**OpenGolfAPI (2026-12-04):** the commissioner found opengolfapi.org (free, no key, community-built US course data
with ties to OpenStreetMap, ODbL license: credit it in the app, and data built on it is shared under the same terms). Builder is
trying it for Sunday Dec 6 at Goose Pond. Next session: ask how it went; compare its rating/slope/par/stroke index
with the scorecard and GolfCourseAPI before using it (backup for course lookup; hole locations for the pace-of-play
map). opengolfapi.org is blocked by this workspace's network unless allowed.

**Drag-and-drop pairings (2026-12-06):** TeeSheetEditor (admin round page). Pointer events: mouse drags after 6 px,
touch after a 300 ms hold (touchmove preventDefault while dragging); drop zones `data-drop` (group index, -1 =
unassigned), chips `data-swap` (drop on a player = swap). `movePlayer` (exported, unit-tested) clears a scorer who
leaves. Undo stack (30). Auto-scroll within 90 px of the top / 150 px of the bottom (sticky Save bar). Tests:
test/movePlayer.test.ts, e2e/drag-pairings.spec.ts (CDP touch). Next: finger signature after the PIN (commissioner:
both).



## Batch 7 findings (2026-12-06): OpenStreetMap completeness, satellite imagery, GolfCourseAPI free plan

Research only. Nothing in the app, the database or OpenStreetMap was changed. Written by Grok Bot (research helper) for
Builder. Times are Chicago time. No API key or sign-up was used anywhere;

### 1. Overpass API: how complete is OpenStreetMap for Goose Pond and nearby courses?

**Plain words:** the Lake Course is mapped very well (every green, most tees, fairways, bunkers and the three lakes) but
**has no hole lines at all, so no hole numbers and no par in OSM**. The Plantation Course is only an outline: no greens,
tees, fairways or bunkers. Hampton Cove and The Ledges have hole lines with the hole number and par; the Valley Hill
nines have greens and fairways but no hole lines. For Goose Pond, the hole-by-hole map must come from the polygons plus
the 18-hole hand match, not from OSM hole numbers.

How it was counted: Overpass queries (overpass-api.de, with fallback mirrors) on Dec 6 2026, about 6:28 to 6:36 PM Chicago
time. For the Lake relation 3303849, the Plantation way 244379383 and the Lakeside way 603152509, Overpass `area()` returned
nothing (no area exists for them), so the course outline was used as a `poly:` filter. The Lake counts match an earlier
bounding-box count (18 greens / 50 tees / 20 fairways / 51 bunkers / 3 water hazards). "Expected holes" is the hole count
the course has, for scale only: tees and bunkers have no fixed expected number, and par 3s normally have no fairway.
Machine-readable copy of the same numbers: `overpass_completeness.csv` on the research box (see the end of this section).

**Goose Pond - Lake Course** (OSM data read Dec 6 2026, 6:34 PM Chicago time)

| What | Count in OSM | Against 18 holes |
|---|---|---|
| golf=green | 18 | 18 of 18 |
| golf=tee | 50 | about 2.8 per hole |
| golf=fairway | 20 | par 3s usually have none |
| golf=bunker | 51 | about 2.8 per hole |
| golf=water_hazard | 3 | |
| natural=water inside the course | 3 (0 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**Goose Pond - Plantation Course** (OSM data read Dec 6 2026, 6:34 PM Chicago time)

| What | Count in OSM | Against 18 holes |
|---|---|---|
| golf=green | 0 | 0 of 18 |
| golf=tee | 0 | none mapped |
| golf=fairway | 0 | none mapped |
| golf=bunker | 0 | none mapped |
| golf=water_hazard | 0 | |
| natural=water inside the course | 0 (0 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**RTJ Hampton Cove (3 courses)** (OSM data read Dec 6 2026, 6:28 PM Chicago time)

| What | Count in OSM | Against 54 holes |
|---|---|---|
| golf=green | 44 | 44 of 54 |
| golf=tee | 169 | about 3.1 per hole |
| golf=fairway | 40 | par 3s usually have none |
| golf=bunker | 50 | about 0.9 per hole |
| golf=water_hazard | 27 | |
| natural=water inside the course | 28 (1 not also tagged water_hazard) | |
| golf=hole ways | 36 | with ref (hole number): 36; with par: 36 |

**Valley Hill - Hillside (9)** (OSM data read Dec 6 2026, 6:28 PM Chicago time)

| What | Count in OSM | Against 9 holes |
|---|---|---|
| golf=green | 9 | 9 of 9 |
| golf=tee | 0 | none mapped |
| golf=fairway | 9 | par 3s usually have none |
| golf=bunker | 21 | about 2.3 per hole |
| golf=water_hazard | 0 | |
| natural=water inside the course | 2 (2 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**Valley Hill - Valleyside (9)** (OSM data read Dec 6 2026, 6:36 PM Chicago time)

| What | Count in OSM | Against 9 holes |
|---|---|---|
| golf=green | 9 | 9 of 9 |
| golf=tee | 0 | none mapped |
| golf=fairway | 9 | par 3s usually have none |
| golf=bunker | 20 | about 2.2 per hole |
| golf=water_hazard | 0 | |
| natural=water inside the course | 2 (2 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**Valley Hill - Lakeside (9)** (OSM data read Dec 6 2026, 6:35 PM Chicago time)

| What | Count in OSM | Against 9 holes |
|---|---|---|
| golf=green | 9 | 9 of 9 |
| golf=tee | 31 | about 3.4 per hole |
| golf=fairway | 9 | par 3s usually have none |
| golf=bunker | 16 | about 1.8 per hole |
| golf=water_hazard | 0 | |
| natural=water inside the course | 1 (1 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**Huntsville Country Club** (OSM data read Dec 6 2026, 6:30 PM Chicago time)

| What | Count in OSM | Against 18 holes |
|---|---|---|
| golf=green | 0 | 0 of 18 |
| golf=tee | 0 | none mapped |
| golf=fairway | 0 | none mapped |
| golf=bunker | 28 | about 1.6 per hole |
| golf=water_hazard | 3 | |
| natural=water inside the course | 3 (0 not also tagged water_hazard) | |
| golf=hole ways | 0 | with ref (hole number): 0; with par: 0 |

**The Ledges** (OSM data read Dec 6 2026, 6:31 PM Chicago time)

| What | Count in OSM | Against 18 holes |
|---|---|---|
| golf=green | 23 | 23 of 18 |
| golf=tee | 87 | about 4.8 per hole |
| golf=fairway | 20 | par 3s usually have none |
| golf=bunker | 77 | about 4.3 per hole |
| golf=water_hazard | 4 | |
| natural=water inside the course | 4 (0 not also tagged water_hazard) | |
| golf=hole ways | 18 | with ref (hole number): 18; with par: 18 |

**Things to know about these numbers**

- **Lake Course greens:** all 18 `golf=green` polygons exist, but they are not 18 holes' greens. One tagged green (the one
  labelled G5 in my notes) matched no hole, and the hole 9 green is **not tagged golf=green**: it is the unlabelled inner ring
  of fairway relation 18814338. So 17 of the 18 holes have a tagged green, plus one extra tagged green. Builder's hand match
  covers all 18 holes.
- **Lake water:** all 3 `natural=water` bodies are also tagged `golf=water_hazard` (no lake is missing a hazard tag).
- **Plantation:** only the course outline is in OSM (way 244379383). Nothing inside it. Nothing to import for it.
- **Hampton Cove (54 holes in 3 courses):** the 36 hole lines are the Highlands and River courses, hole numbers 1 to 18
  twice, every one with `ref` and `par`. The Short Course has no hole lines. Greens are 44 of 54, so about 10 are missing
  (I did not break this down per course).
- **The Ledges:** 18 hole lines with `ref` and `par`, so it is the best-tagged course of the group. 23 greens for 18 holes
  means it also has practice or extra greens.
- **Valley Hill (Hillside, Valleyside, Lakeside nines):** 9 greens and 9 fairways each, nothing for hole numbers. Only
  Lakeside has tee polygons (31). Hillside and Valleyside have none.
- **Huntsville Country Club:** no greens, tees or fairways; only 28 bunkers and 3 water bodies.
- **Becky Peirce:** not mapped as a golf course in OSM (a name search returned only streets named Becky). Not counted.

**Recommendation (Item 1):** use OSM polygons for Goose Pond Lake (greens, tees, fairways, bunkers, water are good enough
for a hole map) and keep the 18-hole match for numbers and par; do not expect `golf=hole ref` for it. For other courses,
OSM can supply hole numbers only at Hampton Cove (two of three courses) and The Ledges, so any "any course" feature needs a
fallback (scorecard yardage and par from GolfCourseAPI or the commissioner). If the commissioners want it fixed at the
source, a person with an OSM account could add `golf=hole` lines with `ref` and `par` to the Lake Course; I did not edit OSM.

### 2. Satellite imagery for a hole map at zoom 18 to 20

**Spot used:** the Lake Course green on the peninsula in the lake (hole 17 in the hand match), at 34.58596, -86.07798,
a recognizable shape. Tiles were fetched and stitched at z18, z19 and z20 (640 pixel windows centred on the green). Files
are on the Grok research box in `/workspace/goose-pond/imagery/` (not in this repo):

- `usgs_naip_z18-20.png` and `esri_world_imagery_z18-20.png` (three panels each, labelled)
- `comparison_naip_vs_esri_z18-20.png` (both side by side, rows z18, z19, z20)
- `raw/` (the unlabelled crops), `fetch_imagery.py` (the script, no keys in it), `naip_identify.json` (USGS image dates)

| | USGS NAIP | Esri World Imagery | MapTiler Satellite | Mapbox Satellite |
|---|---|---|---|---|
| Captured here | **Yes** (z18, z19, z20) | **Yes at z18 and z19. z20 returned a gray "Map data not yet available" tile** | **No**: needs a MapTiler key and I did not sign up | **No**: needs a Mapbox token and I did not sign up |
| Clarity at the green | Sharp. Greens, bunkers and mowing lines are clear. z19 and z20 are enlarged from 0.6 m pixels, so they look soft but still readable | Sharp at z18 and z19. Fairway, green and bunkers clear. Pond looks dark green | n/a | n/a |
| Image date / resolution at this spot | NAIP flown Sep 24 2023, 0.6 m, natural colour (USGS service data) | Vantor (Maxar) Nov 27 2021, 0.46 m source, 0.3 m sampling, tiles to level 19 here (Esri service data) | Docs say aerial imagery as recent as 2026 and satellite 2021 to 2022; 5 to 50 cm in the US; spot not checked | Docs say 0.6 to 0.3 m regional coverage to z18, select areas z21+; spot not checked |
| Max zoom | Dynamic image service: any z, but real detail ends at about z18 to z19 (0.6 m pixels). The cached tile service stops at about z16 | z19 here (z20 empty) | z22 (docs) | z20 (Mapbox imagery FAQ); the tileset page says select areas go to z21+ |
| Free-tier commercial use | **Yes**, public domain, no restrictions | **Yes**, if you use an ArcGIS Location Platform free subscription and send a token with every request | **No**: Free plan is non-commercial use and R&D for commercial products; production needs Flex ($30/month) | Mapbox terms license apps (I read only part of them); the Raster Tiles API price page shows a free tier (below) |
| Attribution | Requested: "Map services and data available from U.S. Geological Survey, National Geospatial Program." | Required: "Powered by Esri" plus data attribution ("Esri, Maxar, Earthstar Geographics, and the GIS User Community" per Esri docs; the service now reports Vantor) | Required: MapTiler logo on the map on the Free plan, and MapTiler attribution | Required: Mapbox attribution when shown publicly |
| Monthly free limit | None published (no rate limit found in USGS pages) | 2,000,000 basemap tiles, 1,000 sessions, 1,000 static maps | Free: 100,000 API requests, 5,000 map sessions a month | Raster Tiles API: 750,000 tile requests a month free |
| Tile caching or storage | Public domain, so storing is fine | Not allowed beyond temporary operational caching (Location Platform terms) | Only a single user's temporary cache; bulk download prohibited without agreement | Local cache for performance only, up to 30 days; imagery only for use inside Mapbox platforms; feature tracing for commercial use prohibited |

Notes on the table:

- **What I actually called.** USGS: the dynamic `USGSNAIPPlus` ImageServer `exportImage`, which needs no key (the cached
  `USGSImageryOnly` tile service returns 404 above about z16 here). Esri: tiles from `services.arcgisonline.com` without a
  key, 75 tiles total, for this comparison only. Esri's current terms and docs say apps should send an ArcGIS Location
  Platform token (`ibasemaps-api.arcgis.com`), so **do not ship the keyless URL**; the free signup is a task for the
  person, and I did not do it.
- **MapTiler and Mapbox** were not captured because both need an account key; I did not take the keys from their demo
  pages. Their numbers above are from their official pricing, docs and terms pages (links below), not from a test.
- **Tracing from imagery:** Mapbox forbids tracing or extracting features for commercial use (non-commercial and OSM editing
  only). USGS NAIP has no such limit. Use NAIP if anyone wants to measure from imagery.
- **MapTiler terms:** the "Free" tier is non-commercial. The league app is a commissioner-run community app that is not
  selling anything, but I am not a lawyer; MapTiler says commercial production needs a paid plan.
- The USGS "hole 17 peninsula" green is only a recognizable landmark; no hole data was taken from the imagery.

**Recommendation (Item 2):** for a Goose Pond hole map use **USGS NAIP** as the default background: free, public domain,
no key, no limit published, and Alabama 2023 imagery at 0.6 m is current (Sep 2023). Offer **Esri World Imagery** as a
sharper-looking option only if the person creates a free ArcGIS Location Platform account (token in a server env var,
never in the repo; attribution on the map; no tile storage). Skip MapTiler (free is non-commercial) and Mapbox (needs an
account token, 30-day cache limit, no commercial tracing) unless the other two fail. Plan for z18 as the native detail limit everywhere and
let z19 to z20 be an enlarged view of the same pixels.

Official pages used (all read Dec 6 2026):
USGS terms https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map ;
USGS imagery services https://www.usgs.gov/faqs/what-are-urls-imagery-services-national-map-and-are-they-cached-or-dynamic ;
NAIP https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip ;
USGS NAIP Plus service https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer ;
Esri pricing https://developers.arcgis.com/pricing/ ;
Esri terms summary https://www.esri.com/en-us/arcgis/products/arcgis-location-platform/overview ;
Esri attribution https://developers.arcgis.com/documentation/esri-and-data-attribution/interactive-maps/ ;
MapTiler pricing https://www.maptiler.com/cloud/pricing/ ;
MapTiler terms https://www.maptiler.com/terms/cloud/ ;
MapTiler Satellite https://docs.maptiler.com/schema-raster/satellite/ ;
Mapbox pricing https://www.mapbox.com/pricing ;
Mapbox Satellite https://docs.mapbox.com/data/tilesets/reference/mapbox-satellite/ ;
Mapbox imagery FAQ https://www.mapbox.com/imagery ;
Mapbox terms https://www.mapbox.com/legal/tos .

### 3. GolfCourseAPI free plan (docs only, no live call)

**How this was checked:** the official OpenAPI spec (https://api.golfcourseapi.com/docs/api/openapi.yml, version 1.4.0),
the changelog (https://golfcourseapi.com/changelog/), the pricing on https://golfcourseapi.com/ and the terms
(https://golfcourseapi.com/terms, updated Oct 19 2026). **Not tested with a key**: I did not sign up and used no key. The
answers below come from the docs and their schema examples, not from a real response.

| Question | Answer |
|---|---|
| Per-hole yardage for every tee? | **Yes in the schema.** `GET /v1/courses/{id}` returns `tees.male[]` and `tees.female[]`; each tee box has `holes[]` with `par`, `yardage`, `handicap` (stroke index) and, where the scorecard is in meters, `meters`. Also `total_yards`, `par_total`, course and slope rating, and (since Nov 19 2026) front and back nine ratings and bogey rating. Whether every real course has every tee filled in is not stated; check Goose Pond live. |
| Course latitude and longitude? | **Yes**: `location.latitude` and `location.longitude` (decimal degrees, read-only) on search and course detail since v1.1.0 (Sep 13 2026), omitted for a few courses. It is one point per course, not per hole, green or tee. |
| Search by location or radius? | **Not on the free plan.** `GET /v1/proximity` (latitude, longitude, radius up to 50 mi or 80 km, limit up to 25, nearest first) needs Pro or Enterprise; Free gets 403. Free has `GET /v1/search?search_query=` by course or club name only. |
| Daily request limit? | **Free: 35 requests per day.** Pro $9.99/month: 10,000 a day. Enterprise $24.99/month: 100,000 a day. The pages do not say which time zone the day resets in. |

Extra points that matter for Builder:

- Search returns only a summary with a **count** of tees. The hole yardages come from a **second call** for each course,
  so one course lookup costs 2 of the 35 daily calls.
- Terms allow caching and storing what is returned for your own users' requests, inside your own app only; no bulk
  crawling (including loops over search or proximity), no sharing or re-exposing the data, and the key must not sit in
  client code or a public repo. So save a course to the database once and read it from there.
- Per-hole GPS (green, tee, hazards) is not in this API at all. That is what OSM / OpenGolfAPI add.
- Builder's workspace has a key proxy for api.golfcourseapi.com (earlier note: placeholder `proxy-injected`), so a live
  check of Goose Pond Lake and Plantation (are all tees and holes filled in?) can be done with 2 to 4 calls without any
  new key.

**Recommendation (Item 3):** the free plan is enough for "look up a course once and store it" (scorecard yardage, par,
stroke index, ratings) at about 17 courses a day, and it cannot find courses near a place. Keep it as the scorecard
source and course-name search; use OSM for hole shapes. If a "courses near me" search is ever wanted, Pro ($9.99) is
needed, or use OpenGolfAPI / OSM for location.

### Correction to an earlier note in this file

The 2026-12-04 OpenGolfAPI note says "opengolfapi.org is blocked by this workspace's network unless allowed." From the Grok
research box, `api.opengolfapi.org` was reachable on Dec 6 2026: free, no key, ODbL data, credit
"© OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI", anonymous limit about 1,000 requests a day per IP (response
headers showed 500 on one call; treat it as "a few hundred to 1,000"). Builder's own workspace may still block it; re-test.

### Where the Batch 7 working files are

On the Grok research box, not in this repo: `/workspace/goose-pond/batch7/` (Overpass scripts, JSON results,
`overpass_completeness.csv`, GolfCourseAPI spec copy in `gcapi/`), `/workspace/goose-pond/imagery/` (stitched imagery),
`/workspace/goose-pond/` (Lake Course hole match `matches.json`, `lake_hole_elevations.csv`, `lake_elevation.png`,
`lake_osm_map.png`). Ask the commissioner or Grok Bot to copy any of them into `docs/` if Builder needs them in the repo.

## Course library: Alabama 1 fixes from Stephen (2026-12-13)
- Stephen checked Alabama 1 by hand. Closed: Arab CC, Athens G&CC, Becky Peirce Municipal, Decatur CC, Fox Run, Guntersville Golf Club.
  Renamed: Albertville G&CC is now Big Spring Lake Golf Club; Fort Payne CC is Terrapin Hills Country Club.
  Duplicates: "Burningtree Country Club" (the map's "Burning Tree Country Club" is kept) and "Goosepond Plantation Golf Course" (Goose Pond Colony – Plantation is kept).
- A part can now carry a `drop` list (exact names, case ignored). Those names never enter the library from either list.
- Each run, parts already started follow list changes: dropped names are deleted from `course_library`, and new list names are queued.
  This costs no lookups. No migration and nothing for Builder to run. The two new names (Big Spring Lake, Terrapin Hills CC) take 4 lookups.
- Still on Stephen's list: "Hillside Golf Course" (map only; he couldn't find it). Left in place; it was not found anyway.
- Second batch (same day): dropped Jetport (it is Sunset Landing), Lake Guntersville State Park GC (renamed on the list to Eagles Nest Golf Course),
  Lakeside / Valleyside / Hillside (Valley Hill CC's three nines; Valley Hill stays), Robert Trent Jones Golf Trail Hampton Cove (its three courses stay),
  Madison Golf Center and Repar Golf DP (driving ranges), The Golf Club, Valley View Golf Course and Cedar Ridge Golf Course (closed).
- A dropped row the library had itself added to the app ("Added") also gets its course marked closed: off Start a round, past rounds kept,
  reopen from Admin › Course library › Closed courses. "Already here" courses are never touched.

## Course library: each part waits for Stephen's OK (2026-12-13)
- **Builder, please run migration `0095_course_library_review.sql` on live.** It only widens `course_library.status` to allow
  `held` and `removed`. Until it runs, new parts don't start (the insert is refused and the part waits); lookups of parts already
  started go on as before.
- A part now fills its list `REVIEW_DAYS_AHEAD` (7 since 2026-12-14, Stephen: see South Georgia now; was 3) days before its date, as `held`: no lookups. Admin › Course library shows
  "waiting for your OK", a Remove button on each course not yet looked up (Put back undoes it), and "List looks right: start …".
  Start turns `held` into `queued`, even before the part's date. Removed rows are never looked up and are not re-added by the list sync.
- A held part counts as busy, so no other part starts early behind it. "Still open?" waits until a part has nothing held or queued.
- Alabama 2 (North, Dec 14) fills on the first run after 0095 and waits for Stephen.
- Still open? now has "Same course as [library name] → Merge" (Stephen, 2026-12-13: Burningtree Country Club and Goose Pond – Plantation).
  If the library added its own copy, `merge_courses` keeps that copy (course-database tees), renames it to the app course's name and
  moves the app course's tees over marked "(old card)", rounds unchanged. If not, the library name is just linked. No migration (0087 has merge_courses).

## Map editor crash while tracing (Stephen, Burningtree, 2026-12-13)
- Cause: the first tee/green saves move the course's saved spot (recentreCourse), which used to rebuild the Leaflet map. A hole photo
  still loading then added itself to the removed map ("Cannot read properties of undefined (reading 'appendChild')").
- Fix (CourseMapEditor): the map is built once, when there is first a place to show, and removed only on leaving the page; late photo
  loads check that their map and layer are still current.
- New src/app/error.tsx: a readable white card ("Something went wrong on this page", Try again / Go back) instead of Next's
  dark-on-dark message. Shows the error digest as "Code for Claude".

## Find friends on Me (Stephen, 2026-12-13)
- Me › Find friends: search by name (2+ letters, GET ?find=) across everyone with an account (players.user_id set), up to 20,
  yourself left out. Shows only name, photo and home club, with Follow. Roster players who never signed in aren't found.

## Spanish (Stephen, 2026-12-13, for the Panama group) — all 3 steps done
- English or Spanish for the screens players use; admin stays English. Plan: step 1 sign-in, tabs, side menu, Me;
  step 2 Start a round, scorecard, hole map; step 3 leaderboards, Feed, Chat, Events, Standings.
- How: lib/i18n.ts `translate(lang, englishText, vars)`; the English text is the key into src/i18n/es.ts (missing → English).
  Server pages `const t = await getT()` (lib/i18nServer); client components `const t = useT()` (components/LangProvider,
  set in the root layout). Language: cookie `gfc-lang` from Me › Language / Idioma (LangPicker, actions/lang), else the
  phone's Accept-Language (Spanish first → Spanish), else English. `<html lang>` follows it.
- test/i18n.test.ts fails if a line inside t(…) has no Spanish, or its {parts} differ. Playwright runs in en-US, so e2e stays English.
- The Spanish was written by Claude; a native speaker should look it over.
- Steps 2 and 3: StartRoundForm, CourseFinder, CasualCard, c/[code] (Scorecard, Sign, TakeOver), HoleMap, the game panels,
  leaderboards (Live, EventLive), events pages (not admin), Feed, Chat, Standings and the boards they use. Shared server
  components that translate (StandingsTable, NassauBoard, SkinsBoard, CalcuttaBoard, MemberGuestBoard, EventRowCard,
  RoundsInPlay, WeatherBox) are now async and call getT(); unit tests render them with `await Comp(props)` and mock
  lib/i18nServer. Files where a loop variable is called `t` use `tr` for the translator.
- Text passed to t() as a variable (t(TITLE[k]), t(net ? 'Net' : 'Gross'), server error messages) is not seen by the
  i18n test: add its Spanish by hand. Some long sentences built from pieces stay English for now (they fall back safely).

## Launch check (Stephen, 2026-12-13)
- Data safety: every public table has row security on; tables with no policy are server-only. Players can update only
  `home_club` and `pin_hash` on their own row (column grants), so nobody can make themselves commissioner. Secret keys
  are read only in server files; no client component imports the admin client. Every server action and /api route
  checks who is asking (cron uses CRON_SECRET). Guest card PINs have attempt limits (pin_attempts, pin_blocks).
- Load: live screens (leaderboards, chat, draft, lineups, bracket, Ryder board) now pause their polling while the phone
  screen is off or the tab is hidden, and refresh once when it comes back (lib/poll.ts `everyOnScreen`, test/poll.test.ts).
- Costs and plans (as of this note): Supabase Free (500 MB database, no daily backups, pauses after a week idle);
  Vercel Hobby (free, personal non-commercial use only); GolfCourseAPI and GolfCore free tiers. Recommended before a wider
  launch: Supabase Pro ($25/mo, daily backups, no pausing). Vercel Pro ($20/mo) if the club is run as a business.
  Player photos are stored in the database (up to 200 KB each), so about 1,000 photos would use 200 MB.
  **Builder, please report:** the live database size (Supabase › Database › usage) and this month's Vercel usage.
- Still open? (Stephen, 2026-12-13): Gunter's Landing was offered as "Sunset Landing". Now the "Same course as" box picks
  a course for you only on a close name match (LIKELY_SAME, e.g. Hiddencreek / Hidden Creek, Eagle's Nest / Eagles Nest);
  otherwise it starts on "Choose". New **Keep, it's open** button (keepCourseOpen) adds the course to its library part as
  linked ("Kept open by the commissioner"), so it leaves the list. No migration, no lookups.
- Library **New name** (Stephen, 2026-12-13: "if the course has a different name now nothing I can do"; Robert Trent
  Jones at the Shoals is The Shoals – Fighting Joe and The Shoals – Schoolmaster). On a course not found yet (waiting,
  waiting for OK, or not in the course database): type the new name, or several, one per line (renameLibraryRow). The
  old row becomes Removed with "New name: …" (so the list file doesn't bring it back); each new name joins the part with
  "Was …", waiting like the old one. No migration. The data files don't need editing for these.
  A course already found (linked, added, incomplete) takes one new name: the app course is renamed and the library row
  keeps the old name with "Now called …" (Stephen, 2026-12-13: Cullman Golf Course).

## Phone walk-through (Stephen, 2026-12-13)
Every player screen checked on a phone, in the apple and retro styles: no page errors, nothing wider than the screen. Fixed:
- Leaderboard "Advancing" label sits under the name now. It was cut off with long names.
- Me: "Venmo / Cash App" button fits on two lines.
- Results chat post says "Season points are on the standings." (was FedExCup).
- Empty Feed points to Find friends on Me.
Noted, not changed:
- Match-play event rounds don't count in stats, handicap or trophy rooms (stroke events only, by design). Ask Stephen if he wants that changed.
- A React #418 hydration warning showed once on /events in the opener e2e. Not reproduced in 15+ reruns.

## Remove any library course (Stephen, 2026-12-13: Golf Panama)
Remove now shows on every course in a part, not just ones not looked up yet. A course already in the app is also marked closed (hidden from Start a round, past rounds kept). Put back reopens it and restores its old status, with no new lookup. No migration.

## App store housekeeping (Stephen, 2026-12-13, before the Apple and Google apps)
- **Privacy page** `/privacy`, public (lib/publicPaths). Linked from sign-in, Me and Delete my account. The contact is the oldest commissioner's email, read from players at render (never written in code); `PRIVACY_EMAIL` env overrides it. Use `https://huntsville.golfformatclub.com/privacy` as the store privacy URL.
- **Delete my account** Me › Delete my account (`/me/delete`, actions/account.ts `deleteMyAccount`). Stephen chose "keep scores, hide name": the players row stays (league scores, points, standings unchanged) renamed "Former player", email null, user_id null, pay names/bag/club yards/home club/PIN cleared, findable and on_tour off. Deleted: photo, follows (both ways), spectator follows, feed likes/comments, round reactions, chat messages/reactions/reads, goals, course favorites, hole notes, trophy shares, club members, weekly signups, PIN attempts/blocks, phones registered for notifications (push_devices, store apps step 6). Everyday rounds: alone = deleted; shared = my line becomes guest "Former player" so the others' cards stay whole. The auth user is deleted and the session ends. A commissioner can't delete (hand the role on first). audit_log gets entity `account_deleted` with the player id only.
- **Sign in with the 6-digit code** After "Email me a sign-in link", the page offers "Or type the 6-digit code from the email" (`signInWithCode`, verifyOtp type email, same per-IP/email limit as password tries). The link still works.
  - **Builder, live Supabase:** Authentication › Email Templates › Magic link: add `<p>Or type this code on the sign-in page: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>` under the Sign in link (docs/RUNBOOK.md part 3 has the full template). Without it the code box shows but the email has no code. Local: supabase/templates/magic_link.html.
- No migration. e2e store-ready.spec.ts.
- Before the store apps: home-screen name and icon done (below). Money wording: Stephen chose to leave dollars, pots, Calcutta and Venmo as they are ("other apps have it"). If Apple rejects for betting, hide them only in the store apps (website unchanged).
- **Later the same day:** live Supabase sends 8-digit codes (Builder added `{{ .Token }}` to the live Magic link template and left the length at 8). The code box and `signInWithCode` take 6 to 8 digits, so no Supabase change is needed. Wording is "the code from the email" (no digit count).
- **Home-screen name and icon:** `src/app/manifest.ts` (/manifest.webmanifest, public path): name Golf Format Club, short name "Golf Format", standalone, navy #0a1838. Icons flag-on-navy made from brand/flag-icon.png: brand/app-icon-192.png, app-icon-512.png, app-icon-maskable-512.png (art inside the safe circle), apple-touch-icon.png (180). Layout metadata: apple icon + appleWebApp (full screen from the iPhone home screen). The store wrappers should reuse these icons.

## Security and no-tracking check (Stephen, 2026-12-13: "make sure we are secure")
- **Headers** on every page (next.config.ts): HSTS, nosniff, X-Frame-Options DENY + CSP frame-ancestors 'none', base-uri/object-src/form-action locked, Referrer-Policy, Permissions-Policy (location self only), no X-Powered-By. No script CSP yet (Next inline scripts, USGS/OSM images): a later step if wanted.
- **Dependencies:** pnpm audit was 4 advisories, all postcss bundled in Next (build-time only). Fixed with an override in pnpm-workspace.yaml; audit now clean. Next 15.5.29, React 19.3.1.
- **Rechecked:** every admin page and route checks the commissioner; every action and API route checks sign-in (lang.ts only sets a cookie); every public table has RLS on and no policy is open to anon; no keys in the repo (.env.example placeholders only).
- **No tracking:** no analytics, ads or trackers in the app. Cookies: sign-in, language, style, club name. Privacy page now says so. Rule added to NEW-CHAT.md.
- Privacy contact (Stephen: "Let fix that"): the email is no longer in the page. A "Show email" button calls actions/privacy.ts privacyContact (oldest commissioner, or PRIVACY_EMAIL), a few taps per IP per 10 minutes.

## Match play counts in stats, League handicap and trophy room (Stephen, 2026-12-13: "count full cards only")
leagueHandicapServer `handicapRounds` (used by stats, League handicap and trophies) now also counts match-play event rounds, any round kind, when the event's team_match is none (singles) or best_ball (own ball), and only when every hole of the tee has a score: a match that ended 4&3 doesn't count, even with a full front nine. Scramble and alternate-shot team matches and Ryder Cup stay out. Same signed/locked/final rule as stroke rounds. **Visible effect on live:** non-GHIN players who played full-card matches may see their League handicap and stats change. No migration. e2e league-handicap.spec.ts.

## Admin phone walk-through (Stephen, 2026-12-14)
All 22 admin screens checked on a phone (scratch spec, not committed): no page errors, nothing wider than the screen. Fixed:
- End event anyway: a player with no scores said "no scores missing"; now "all 18 holes missing" (lib/forceLock holesText).
- End event anyway: each player line named the card as "Round 1 · Group 2" (numbered as on the round's score sheet) instead of every name in the group again.
- Round scores: "Swipe sideways for all 18 holes →" above each grid on phones (hidden on wide screens).
- A group's card, Edit a score: Player gets its own full line, so names aren't cut off.
- Event admin page: on an existing event the details form (name, format, handicaps, rounds, Save event) starts folded behind
  "Edit event details" (▼ Open / ▲ Close). Status and Finalize stay open; the setup list's "Event details" link opens it.
  New events show it open. e2e specs that edit an event click "Edit event details" first.
No migration.
- **Nassau e2e fixed (same day; Stephen: "look into why dollar amount is off").** Not an app bug: the Join button flips at
  once (instant buttons), and the test closed sign-up before the save arrived, so the join was refused ("Sign-up is
  closed") and the Nassau had 2 players, so the dollars came out +$10/−$10 instead of +$20/−$10/−$10. nassau.spec now
  waits for the saved `in_nassau` before starting the round. Real players aren't affected (a refused save shows its
  error and the button flips back).

## Store apps, step 1: phones and notification switches (2026-12-14)
- Design: docs/superpowers/specs/2026-12-14-store-apps-design.md. Plan: docs/superpowers/plans/2026-12-14-store-apps.md.
- **Builder, please run migration `0096_push_devices.sql` on live.** New table `push_devices` (one row per phone that gets
  notifications; RLS: a player sees and removes only their own; the server writes). New player columns, all `true` to start:
  `notify_tee`, `notify_results`, `notify_chat`, `notify_follows`, `email_tee`, `email_results`; and `app_style_chosen`
  (`false`, set `true` for anyone not on the default retro style). Nothing in the app uses them yet.
- **Order:** later steps read these columns, so their pushes wait until Builder confirms 0096 is on live; otherwise every
  page would fail to load the signed-in player.
- Tests: supabase/tests/push_devices.test.sql (11 checks).

## Store apps, steps 2–6: notifications and the in-app website (2026-12-14)
- **Needs 0096 on live first** (see step 1): the signed-in player now reads `app_style_chosen` and the `notify_*` / `email_*` columns.
- Sender: lib/push.ts (FCM HTTP v1). Vercel env `FCM_SERVICE_ACCOUNT` (Google service-account JSON) turns it on; without it nothing is sent and emails go out as before. `PUSHER=fake` in tests (Playwright sets it); `/api/test/pushes` shows the fake's messages and is a 404 unless `PUSHER=fake`. Tokens and keys are never logged.
- Who gets what: lib/notify.ts and lib/notifyMoments.ts. Tee sheet sent, evening-before reminders (incl. bracket matches), event finalized (your place and points; followers of the winner), chat posts (not the author), a followed player's finished round (not to people on the same card; once, when first marked finished). With a phone registered and "Also email me" off, the tee-time email is skipped; everyone else still gets it. There is no results email, so "Also email me" shows under Tee times only.
- In the app (user agent has `GolfFormatClubApp/1 (ios|android)`, lib/inApp.ts): `<html data-in-app>`, no web tab bar (the native one replaces it; the round-in-play bar stays), Apple style on iPhone until the player picks a style (`app_style_chosen`), sign-in leads with the emailed code. The website is unchanged.
- Me › Notifications (app only): Tee times and reminders (+ Also email me), Results, Chat, Followed players, each On/Off in words. A one-time card "Get notified about tee times, results and chat" (Turn on / Not now); nothing is asked or saved until Turn on. Log out in the app removes that phone's row first; Delete my account removes all.
- lib/native.ts talks to the app shell through the `window.Capacitor` bridge it puts in the page (haptics on score entry, the phone's share sheet for exports, notification permission and token, tapped notification opens its page). No Capacitor or Firebase packages are in the website.
- **Read in full before use** (NEW-CHAT rule): `@capacitor-firebase/messaging` 9.0.0 (Apache-2.0, capawesome): Android Java and iOS Swift sources, build files, web code. It uses only FirebaseCore + FirebaseMessaging (Android: firebase-messaging, play-services-base); no Analytics or Crashlytics. It asks for a token only when getToken is called; the iOS app must set `FirebaseMessagingAutoInitEnabled` NO so nothing is fetched before Turn on (store apps step 9).
- Step 7: in the app the phone draws the bottom tabs; components/NativeTabSync.tsx tells the shell's `TabBar` plugin which tabs (tour or own, none signed out), which is current, and opens a tapped tab's page; TabBar.tsx sends the chat badge. Links open the apps once Vercel env has **`APPLE_TEAM_ID`** (Apple Developer › Membership › Team ID) and **`ANDROID_SHA256`** (Play Console › App integrity › App signing key SHA-256; several may be comma-separated): `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` are 404 until then. Both are public.

## Admin › Courses sorted three ways (2026-12-14)
- Stephen: "an easier way to see courses that need holes marked, are complete, or still need information". Admin › Courses now has three buttons with counts: **Needs information** (no tees, a tee missing holes, no rating or slope, repeated stroke index, no map location), **Needs holes marked** (scorecard fine; holes without both a tee and a green on the map, "Holes marked: 7 of 18"), **Complete**. Each row lists exactly what is missing; a Needs-holes row opens the course map. Courses used in a league round or an everyday round come first ("Played"), then area by area in the library's order, then courses not in the library. Closed courses are left out (a count shows). Rules: lib/courseChecklist.ts; data: lib/courseChecklistServer.ts. No migration.

## Course maps outside the US: OpenStreetMap drawing (2026-12-14)
- Stephen, Tucán (Panama): the course map was black. USGS photos and tiles stop at the US border. lib/mapImagery.ts `usgsCovers` (lower 48, Alaska, Hawaii, Puerto Rico); outside it the admin course map (components/CourseMapEditor.tsx) and the players' hole map (components/HoleMap.tsx, lib/holeMap.ts `roughTiles`) use OpenStreetMap tiles (`tile.openstreetmap.org`, credit "© OpenStreetMap contributors") and ask USGS for no photos. Inside the US nothing changed. Elevation and "plays like" stay US only (USGS 3DEP). Still no aerial imagery outside the US (USGS-only photo rule kept; no Esri). Privacy page already says maps come from USGS and OpenStreetMap. No migration.
- Test fix: test/courseLookupUi.test.tsx waits until the lookup has finished before tapping a tee (tee buttons are disabled while it runs; it failed about half the time).

## For Builder: Apple Team ID (after Stephen renews)
- Stephen's Apple Developer membership (Individual, Team ID **552HM4K6MT**) has lapsed. Once he renews, set Vercel env **`APPLE_TEAM_ID = 552HM4K6MT`** so `/.well-known/apple-app-site-association` stops being a 404.

## Outside the US: paste spots from Google Maps; Google aerial photos on the players' hole map (2026-12-15)
- Stephen chose this after reading the rules with me. **Mapbox** (Product Terms 1.6) forbids saving spots marked on its photos except for non-commercial use or for OpenStreetMap, so no Mapbox. **Google Maps app** terms ban using Maps to build a rival to Google Maps; copying a few tee/green spots by hand for a golf app is not that. **Google Map Tiles API** photos may be *shown* only: its policies forbid tracing from them ("don't trace or digitize features from satellite imagery"), so the commissioner's course map never shows Google photos; it stays the OpenStreetMap drawing.
- Course map (components/CourseMapEditor.tsx): "Or paste hole N's tee from Google Maps" box under the tap prompt, every course. lib/pasteSpot.ts reads `8.95251, -79.63702`, `8°57'09.0"N 79°38'13.3"W` and Google Maps links; saves like a tap.
- Players' hole map (components/HoleMap.tsx) outside the US: Google satellite tiles (lib/googleMaps.ts, lib/mapImagery.ts `googleTiles`) with "Google Maps" on the map and Google's credit line below; without a key, the OpenStreetMap drawing as before. HoleGps.tsx no longer preloads USGS photos outside the US.
- **For Builder: Vercel env `NEXT_PUBLIC_GOOGLE_MAPS_KEY`** (then redeploy: it is built into the page). It is a browser key: Google's tiles are fetched by the phone. Stephen makes it in Google Cloud: new project, enable **Map Tiles API**, billing account (card), Credentials › Create API key › Application restrictions: **Websites** `https://huntsville.golfformatclub.com/*` (and any other club domain) › API restrictions: **Map Tiles API** only. Suggest a budget alert ($5). Free: 100,000 tiles a month, then $0.60 per 1,000. Never put the key in code or chat.
- Privacy page: says Google Maps provides the photos outside the US and sees the phone's internet address and the area shown (English and Spanish), updated Dec 15.
- Logo: text "Google Maps" for now (Google allows text where space is short); the official logo file can replace it later.
- Tests: test/pasteSpot.test.ts, test/mapImagery.test.ts (Google tiles), e2e course-map (paste) and hole-map (Panama; Google faked in the test, `NEXT_PUBLIC_GOOGLE_MAPS_KEY=TEST_BROWSER_KEY` in playwright.config.ts). No migration.

## Mobile readiness steps 1–4: test site, scores never lost, server score revisions (2026-12-15, branch `claude/determined-curie-wwmvyf`, NOT on production)
- The independent reviewer's order. Plan and costs: docs/mobile/IMPLEMENTATION-PLAN.md. Test site steps for Builder: docs/mobile/STAGING.md.
- **Test site** (`APP_ENV=staging`): no real email or push even with keys set, "TEST SITE" banner, `X-Robots-Tag: noindex`, refuses to run if `NEXT_PUBLIC_SUPABASE_URL` contains `PROD_SUPABASE_REF` (or that is unset). lib/appEnv.ts.
- **Score queue** (lib/scoreQueue.ts): memory is the working copy and phone storage the backup. When the phone can't save (full, private mode), the score stays in memory, is still sent, saving is retried on every flush, and a red warning is pinned to the top ("This phone could not save N scores. Keep this page open until they send"). Refused scores stay listed until OK. Both cards use lib/pageStorage.ts (no silent in-memory fallback any more; the everyday card no longer fire-and-forgets without storage).
- **For Builder: migration `0097_score_revisions.sql` — TEST project first; production only after the reviewer and Stephen say yes.** Adds `scores.revision/writer/updated_at` (revision set by trigger), `score_history` (every gross change; commissioners only), `admin_edit_score` marks `commissioner:<id>`, `casual_scores.revision/writer`. The code falls back to the old rule if it runs before 0097, so scoring never stops.
- **Rule** (lib/scoreRevision.ts): phones send the revision they saw (`baseRevision`). Same revision: saved. This phone wrote the stored score: its own later edit wins. Otherwise the stored score stands and the phone is sent it ("Hole 7 for Kyle corrected to 5 by the commissioner" on the scorer's card until OK; Stephen: no extra notification). Old pages without a revision: newest-wins as before but never over the commissioner. Commissioner card page has "Every score change".
- Tests: test/appEnv, scoreQueue (+ reviewer's storage failure first, commit 27d16ea), scoreRevision, scorecard (revision scenarios), roundScores, scorecardUi; supabase/tests/score_revisions.test.sql; e2e storage-full, score-corrections.

## Mobile readiness steps 5–7: phone app trial and reviewer report (2026-12-15, branch `claude/determined-curie-wwmvyf`, NOT on production)

- Report for the reviewer: `docs/mobile/REVIEWER-REPORT.md`. Open decision before any store build: `docs/mobile/TRIAL.md`.
- `apps/mobile`: Capacitor 9.2.0 trial, test site only (`GFC_TRIAL_URL`; refuses golfformatclub.com). Left out of the
  pnpm workspace, so the website's install and build don't change. Needs Node 24+.
- Website side: `/api/app/config` (public) reads `APP_MIN_BUILD` / `APP_LATEST_BUILD` (both default 1). **For Builder:**
  nothing to set now; these are for later app updates.
- No new migration in steps 5–7. 0097 (step 4) still goes to the TEST project first.
- 2026-12-15: no free Supabase slot for `gfc-staging` (2 of 2 used: live golf app, Rep CRM). Stephen chose: no paid
  test database for now. Builder makes Vercel **Preview** safe instead (Production untouched): remove
  `RESEND_API_KEY`, `GOLFCORE_API_KEY` and the live `SUPABASE_SERVICE_ROLE_KEY` from Preview; add `APP_ENV=staging`
  and `PROD_SUPABASE_REF=vvdcumpmmbjvgxevliow`. Preview then has no database: it builds but can't read or send anything.
  Real-phone testing waits for a test database (dev branch ~$10/month or Pro), Stephen's call later.

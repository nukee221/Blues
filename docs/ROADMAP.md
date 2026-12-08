# Huntsville Golf Tour app — roadmap and working notes

Updated 2026-12-03. Read this first at the start of every work session. Batches 1–4 are done except Batch 4 step 9's last item (import the 2026 Season Championship from GolfXI, played Dec 6). Live at https://huntsville.golfformatclub.com. Next: that import, then Batch 5 (order set with the commissioner).

## Where things stand
- Phase 1 is built and reviewed on branch `claude/golf-league-app-jftcbi`: the match-play opener
  flow, course lookup (GolfCourseAPI), and go-live hardening. Design: `docs/superpowers/specs/`.
  Setup guide: `docs/RUNBOOK.md`. Open small items: `docs/KNOWN-ISSUES.md`.
- Batch 1 steps 1–13 done (2026-11-20), plus pairing rules, past champions together and by-standings pairings (11b, 11c): poster look, Home/Login, Standings, profile photos and
  home clubs, Events and event page, tee-sheet email and player tee sheet, evening-before
  reminders (rounds and bracket matches; per-event automatic time or manual, Send now).
- Not deployed yet. Batch 1 review done 2026-11-20: unit, integration, database and the full
  phone-sized rehearsal (`E2E_RESET=1 pnpm e2e`) all pass. Next: step 15, deploy for the trial (January).

## Launch plan (decided by the commissioners)
- GolfXI stays the official record through the 2027 season.
- Our app is tried alongside it at real events (website version first).
- Full switch-over at the Season Championship, October 2027.
- A phone-store app by the end of 2027, after the switch-over.

## How we work
- About 15 minutes a day; keep token use low.
- One small step per session: build it, run the tests for what changed, commit, push,
  tick it off below, and name the next step. Start a fresh session each day.
- No per-step reviewer. One review at the end of each batch.

## Brand
- Artwork in `apps/web/public/brand/`: `flag-icon.png` (app icon / header mark),
  `shield-2027.png` (login, Home, emails), `event-banner-example.png` (style for event cards).
  `shield-2027-transparent.png` is the same shield cut out for dark screens (use this one in the app).
- Colors: navy main, red accent, gold highlights (years, points), silver/white trim.
  Dark card-style screens. Our own identity — do not copy other apps' branding.
- Look follows the season poster `docs/brand/season-poster-2027.png`: Anton italic capitals for
  headlines (`.display`), Oswald wide-spaced labels (`.eyebrow`), Inter for text, gold sheen on
  years/positions/points (`.text-gold-grad`), red slanted ribbon (`.ribbon`), dark rows with a
  gold left bar (`.row-card`), pinstriped navy background. Fonts are bundled (no Google call).
  Restyled screens are listed in `src/lib/darkPages.ts`; others sit on a light card until step 13.

## Batch 1 — ready to try at the February 2027 opener
- [x] 1. Theme: brand colors, fonts, header mark, app icon; dark card style on shared layout
- [x] 1b. Poster look (fonts, stripes, gold, ribbon) on Home, Login, Standings, header, tab bar
- [x] 2. Login + Home screen: shield, next event card, Enter code, your standing
- [x] 3. Standings: a column per event (sideways scroll), handicap index beside names
- [x] 4. Profile: photo upload and home club on the Me page; shown on standings/leaderboards
- [x] 5. Event cards and event page restyle (banner style): numbered poster rows like the
      2027 Majors poster (gold number, event logo, name, format line, DATE / TBA). Red ribbon
      reads "TITLES TO DEFEND. TITLES TO TAKE." until dates and courses are announced, then
      "WHO'S NEXT?" (`docs/brand/season-poster-2027-whos-next.png`) with the date and course on
      each row. Under each row's date: "Defending champion" (`defendingChampion` in
      `src/lib/champions.ts`, as on the Home next-event card). Champions strip already on Home.
- [x] 6. Tee-sheet email: locked-in handicap, tees, buttons (leaderboard, tee sheet, event page)
- [x] 7. Reminder emails the evening before each round: per event, automatic at a chosen time
      (6:00 PM default) or manual, plus "Send reminder now" per round (Supabase timer, RUNBOOK)
- [x] 8. Reminder the evening before a self-scheduled match (both players), same setting and Send now
- [x] 9. Guided event setup: steps with check marks (top of the admin event page; the next step is highlighted and links to where you do it)
- [x] 10. Event "next step" box with live counts (groups joined, started scoring, cards signed; refreshes every 30 s)
- [x] 11. Pairings: by handicap, mixed handicaps or random; 2–5 players per group ("Make groups" on the round groups page)
- [x] 11b. Pairing rules (tour-wide): "likes to play with" / "should not be grouped with"; Make groups follows them
      where it can and says which it could not meet (added at the commissioner's request)
- [x] 11c. Round 1: "Put past champions together" (champions list, matched by name). Later rounds: "By standings",
      leaders tee off last; ties first in, last out (finished the previous round earlier = tees off later)
- [x] 12. Start times: first tee time + minutes between groups (7–15), or shotgun (one time, holes 1, 2, 3 …; two groups share a hole past 18)
- [x] 13a. Restyle leaderboard and bracket to the poster look
- [x] 13b. Restyle the scorecard (`/c/[code]`: Scorecard, Sign, TakeOver) to the poster look
- [x] 14. Batch review + fixes (2026-11-20): every suite green, incl. the full rehearsal; fixes listed in KNOWN-ISSUES
- [x] 15. Deploy for the trial: live at https://blues-web.vercel.app since 2026-12-01 (3 commissioners; rest of the roster later)

## Batch 2 — ready to try at the Masters, April 2027
Order: what the Masters needs first, then team formats, then admin helpers. One step per session.
- [x] 0. Log out button on Me (2026-12-01); sign-in confirm page so email previews can't use up links (builder)
- [x] 1. 36-hole events (the Masters is **net**): Total tab on the leaderboard (Pos, Thru, To par, R1, R2, Tot), default for 2+ rounds
- [x] 2a. Stableford (individual): event Scoring setting + editable points table (8/6/4/2/1/0/0), round and
      Total leaderboards rank by points, finalize places by most points (migration 0014)
- [x] 2b. Stableford points per hole on the scorecard, and a points total for each player
- [x] 3. Quota: points on gross scores vs quota (36 − playing handicap), leaderboards by +/−, scorecard "points of quota", finalize by best +/− (migration 0015)
- [x] 4. Teams for an event: Teams page (draw balanced or random, 2–4 per team, auto names like Smith/Edwards, rename, move players), migration 0016
- [x] 4b. Partner picks: commissioner turns them on (Teams page); registered players choose a partner on the
      event page; "Players' picks" draw keeps pairs together and reports picks it cannot meet (migration 0017)
- [x] 5a. Best ball (team) setting and season points: Scoring "Best ball", 1 or 2 scores per hole, season points
      Average or Full; finalize ranks teams (best N net/gross per hole) and awards each player (migration 0018)
- [x] 5b. Best ball on the leaderboards: round and Total boards list teams ("Smith/Edwards", handicaps "9,14")
- [x] 6. Shamble as the tour runs it (rules in `docs/formats/shamble.md`): teams of 2, net at a typed-in %
      (or gross), 1 or 2 scores per hole, Stableford 8/6/4/2/1/0, counts toward FedExCup
      (each player gets the average of the places the team covers, or the team place's full points)
- [x] 7. Forward tee and 4-club: event "Club limit" (3–7 clubs, honor rule) shown on the event page, tee sheet, tee-sheet
      email and scorecard; forward tee = the round's tee, now also named on the scorecard (migration 0020)
- [x] 8a. Team match play: event "Players: Teams" (best ball, scramble or alternate shot, per event; teams of 2 or 4),
      no play-in, bracket drawn from the saved teams, commissioner enters results ("3&2") or forfeits, season points
      Average/Full like shamble (migration 0021). "Save result" also works for individual brackets.
- [x] 8b. Team match scorecard, best ball: all four players score on one card; live "2 UP thru 12"; result from the signed card
- [x] 8c. Team match scorecard, scramble and alternate shot: one score per team, team handicap chosen per event
      (lower % + higher %, average × %, added together × %, or gross; defaults scramble 35/15, alt shot 50%), migration 0022
- [x] 9a. World Cup pods: event "Bracket: Pods, then knockout" + players advancing (e.g. 7); Pods page draws any
      number of pods (mixed handicaps or random), round-robin matches, results (win 1, halve ½), standings; two tied
      split by head to head, other ties ordered by the commissioner (migration 0023)
- [x] 9b. Pods → knockout: top N advance (seeded by pod finish, then points), seeded bracket, top seeds get byes
      (e.g. 7 advance → 1st seed bye, NFL style); season points
- [x] 9c. Live scorecards for pod matches (start card from the Pods page; signed card fills in the result)
- [x] 10. Copy an event: "Copy event" on the admin event page (pick the season): a new draft with the same settings and
      courses; no dates, deadline, players, groups, teams, pods or results
- [x] 11. Field limit with waitlist: event "Field limit"; full → "Join the waitlist" (in order); while registration is open a
      withdrawal (or a higher limit) moves #1 up with an email; after close the commissioner moves players (Move up); commissioner may add over the limit (migration 0024)
- [x] 12. Per-player handicap override for one event (logged): "Handicap overrides" on the admin event page (index + reason);
      tee sheets and match cards use it, unsigned cards already out are recalculated, signed cards stay (migration 0025)
- [x] 13. Enter all groups' scores on one screen (commissioner): "Enter scores for every group" on the round groups page;
      a row of 18 boxes per player, each group saves on its own, every change logged (signing stays on each card)
- [x] 14. Printable tee sheets and scorecards; check-in list: "Print tee sheet, scorecards, check-in list" on the round groups
      page; one scorecard per group per page (par, SI, stroke dots, group code); browser print or Save as PDF
- [ ] 15. Phone-number login (text code) — ON HOLD (commissioner, 2026-12-01): not doing the text option yet
- [x] 15b. Hole-by-hole points grid: on Stableford, quota and shamble round boards, tap a name to open 1–9 + OUT and
      10–18 + IN, coloured (green better than par, orange bogey, red no points)
- [x] 16. Batch 2 review + fixes (2026-12-01): typecheck, build, 100 + 629 unit, 52 integration, all database tests and the full
      32-test phone rehearsal pass; contrast sweep now covers the Batch 2 pages; fix: no empty Leaderboard on pods / team match events; minor items in KNOWN-ISSUES

## Batch 3 — summer 2027, before the Ryder Cup
Rules: `docs/formats/ryder-cup.md` (commissioner's answers 2026-12-01: Red v Blue, always even, gross, one round,
commissioner picks captains and first pick, lineups in the app before the day, points per match point + bonus set per event).
- [x] 1. Ryder Cup setup: Format "Ryder Cup 6-6-6" on the form (Red/Blue captains, first pick, points per match point, winner bonus; gross) — migration 0026
- [x] 2. Captains' draft room: live snake draft in the app until every registered player is on Red or Blue (even teams) — migration 0027
- [x] 3. Lineups: tee time by tee time (first-pick team sends a pair, the other answers with its pair and the singles); field must be a
      multiple of 4; "Make the groups" makes one 2 v 2 group per tee time in round 1 — migration 0028
- [x] 4. The 6-6-6 card: best ball 1–6, modified alt shot 7–12 (each row = that player's ball), two singles 13–18; live segment results
      and the tee time's points on the card; signable once all four matches are decided
- [x] 5. Ryder Cup board: live "Red 22½ – Blue 17½" and every tee time's matches; a tie goes to a chipping playoff on the green
      (commissioner records the winner); finalize season points (per match point + winners' bonus) — migration 0029
- [x] 6. League chat (first version, commissioner 2026-12-01: "go with the suggestions, add to it later"): one tour-wide Chat tab,
      everyone posts; automatic posts for sign-ups, tee sheets out and final results; delete own (commissioners any); emoji
      reactions; a dot on the tab for new messages — migration 0030
- [ ] 6b. Chat later (ideas to choose from): per-event chats, photos, replies, more automatic posts (draft picks, waitlist, eagles),
      push notifications with the phone-store app, links from posts to the event / leaderboard
- [x] 7a. Following: Follow button and follower counts on each player's page; "Following" on Me (standing, next event);
      "People you may know" on Me (played in your group, teammates, same home club, same upcoming event) — migration 0031
- [x] 7b. Followed players pinned at the top of every leaderboard ("Following" strip, round and Total) and a ★ by their names (teams too)
- [x] 7c. Private chat notes about followed players (only the follower sees them): signed up, finished a round (gross, to par),
      won a match (bracket, pod, team), eagle or better — once each — migration 0032
- [x] 8. TV leaderboard that scrolls on its own (private link, no sign-in; admin event page)
- [x] 9. Batch 3 review + fixes

## Batch 4 — before the Season Championship, October 2027
- [x] 1. Season Championship (commissioner 2026-12-01): 54 holes over rounds the commissioner sets (e.g. 36 + 18), net, everyone
      starts even; only the top 8 in points (ties at 8th) sign themselves up, the commissioner adds others; a tie for 1st goes to
      a playoff, the commissioner records the winner (others tied share 2nd) — migration 0034
- [x] 2. Closest-to-the-pin side game (commissioner 2026-12-02): commissioner ticks the holes per round; the scorer enters the
      group's closest on the green with the distance; the card shows the round's leader; winners on the event page and the admin
      round page for paying out (money outside the app; anyone on the green counts) — migration 0035
- [x] 3. Flights (commissioner 2026-12-02): the commissioner places each player in A–D on the admin event page (individual
      stroke-play events); round and Total leaderboards get All / Flight A / B tabs, placed within the flight, same gross/net as the
      event; season points still from the overall finish — migration 0036
- [x] 4. Spectators, public pages (commissioner 2026-12-02): /watch, no sign-in, on only while a commissioner switches it on
      (Admin > Spectators): live leaderboards (rounds, Total, flights), tee sheets, season standings; stars kept on the phone;
      no photos; drafts hidden; not indexed by search engines — migration 0037
- [x] 4b. Spectator accounts: name + email on /watch/join (while Watch is on), email sign-in link like players; stars saved to
      the account (phone stars moved over once); player pages send them back to /watch; commissioner list + Remove — migration 0038
- [x] 5. Players without an email (commissioner 2026-12-01): Admin > Players, email and index optional; listed as "No email
      (can't sign in)"; they get no emails; when they join, the commissioner adds their email to the same player and they sign in
      as usual, history theirs; a commissioner needs an email; emails stay unique — migration 0039
- [ ] 6. Add the past seasons (2023–2026) and check the app's results and points against them (notes: docs/past-seasons.md)
  - [x] 6a. Import page (Admin > Import past events): add a season; upload a Squabbit tournament CSV; preview; match each name to
        the roster or add them without an email; import stroke-play events (cards signed, playing handicaps as Squabbit used
        them); the app works out places and points (no chat posts or emails); remove an import to do it again — migration 0040
  - [x] 6b. Team formats (best ball, shamble, 2-man scramble, alternate shot, team quota, LIV all-scores-count) and individual
        Stableford; guests (no season points, places behind move up); finishing order: the app's scoring or Squabbit's results
        (rain-outs, storms, penalties, the 2024 head start) — migration 0041
  - [x] 6c. Match play (every match kept: pods read from who played whom, playoffs, forfeits; places and points from
        Squabbit's table, as the standings had them), team cups (Squabbit's Ryder Cup file with the real score, or a
        Hackers Cup typed in from the score sheet; 150 winners / 50 losers) — migration 0044
  - [x] 6d. Points options the commissioner chooses per event (double points for the last event of the year, LIV-style
        individual points on top of team points, "winners share 1st and 2nd" team points, no season points), places typed
        in from his sheets (the 2023 Masters and Open), and the points checked against his standings: every event of
        2024–2026 and the 2023 season totals match — migration 0045
- [x] 7. Real-world changes (commissioner 2026-12-02: "all the real world stuff that could happen")
  - [x] 7a. Postpone a round (new date, or "date to be announced"), change its course, move tee times (shift every group, e.g.
        9:30/9:40 to 7:30/7:40, each player emailed their new time), cancel a round (no longer counts) or the event (no sign-ups,
        no points), a notice banner on the event page; each change can be told by chat post and email, and is logged — migration 0042
  - [x] 7b. Rain and injuries, the commissioner deciding each time: suspend play (score entry stops, scores wait on the phones;
        on resume each group finishes from where it stopped, same day or a new one), end a round short (front 9, back 9, or the
        holes every player finished count), replay a round (scores cleared), withdraw a player mid-event (no points, or
        last-place points), a make-up group that plays a round on another day — migration 0043
- [ ] 8. Fixes from the trials
  - [x] "Teams Based On Points" team draw (commissioner 2026-12-02): pair players by season standings among those signed
        up, 1st with last, 2nd with second-to-last, and so on (beside today's balanced-by-handicap and random draws)
  - [x] Date and time boxes stuck out past the other boxes on iPhone (commissioner 2026-12-02): they fit and line up now
  - [x] Course lookup: tap a tee and it is added and saved at once (was: tick tees, "Add selected tees", "Save course");
        the lookup keeps its results, so each further tee is one tap
  - [x] Past (and live) rounds: tap a player on a round's leaderboard for their scorecard and who they played with
  - [x] Events: a season dropdown to see past years
  - [x] Players page: the edit form opens under the player tapped, with its errors and "Saved" there (a rename of an
        imported player looked like it did nothing: the form and its messages were off screen)
  - [x] Max score per hole, per event: a number (max 10) or par + N, gross or net (net double bogey …); the phone stops
        at it, the score sheet refuses more — migration 0046
- [ ] 9. Switch-over to official record (the day itself: the Season Championship, October 2027)
  - [x] Batch 4 review and fixes (docs/KNOWN-ISSUES.md)
  - [x] Download records: Admin > Download records (season points, every scorecard, match play, team cups, players) as
        spreadsheets
  - [x] Switch-over checklist: docs/SWITCH-OVER.md
  - [x] Past Hackers Cups show every match: Admin event page "Cup matches" (paste from docs/past-seasons.md), the event
        page lists each tee time's best ball, alt shot and singles — migration 0047
  - [x] Merge two records of one player (Admin > Players: "Same person as another player?"), and imports match common
        nicknames (Dave = David) — migration 0048
  - [ ] Import the 2026 Season Championship once it is played (Sunday Dec 6, 2026): the commissioner is entering it by hand to learn the app (decided 2026-12-03); keep the Round 1 test event as their starting point

## Batch 5 — side games, club events and GHIN (after the switch-over; commissioner 2026-12-02)
Goal: more for players, and a reason for golf courses to use the app. Order to be set together; ask before each. Skins first (commissioner 2026-12-03); ask for the rest.
- [x] 1. Skins (2026-12-03, migration 0049): per event Off/Gross/Net/Both, ties carry over or win nothing, buy-in per
      player per round; players opt in on the event page while sign-up is open, commissioner ticks anyone until final;
      event page shows each round's winners, payouts and hole by hole. Birdie-wins-ties not built (not asked for).
- [x] 2. Nassau (2026-12-06, migration 0052): per event Off/Gross/Net/Both and Head-to-head or Field pool. Head-to-head:
      every pair in the same tee group, front/back/overall a bet each, automatic press at 2 down (presses can be
      pressed); net = the difference. Pool: low front/back/18 each win a third of the pot, ties split. Players opt in
      like skins. Teams not built (not asked for).
- [x] 3. Calcutta (commissioner 2026-12-06: the commissioner picks the auction type per event; % per place with cuts
      for the club and/or a person off the top; buyers are tour players or typed names; a buyer may sell half back).
      - [x] a. Live auction typed in by the commissioner, payouts, cuts, half buy-back (2026-12-06, migration 0053)
      - [x] b. Silent bids in the app until a deadline (2026-12-06, migration 0054)
      - [x] c. Live bidding in the app, one player at a time (2026-12-06, migration 0055)
- [x] 4. Member/guest and member/member (commissioner 2026-12-06: match length and hole format picked per event; the
      commissioner types the shoot-out winner; guests added by name)
      - [x] a. Teams of 2 in flights (auto by team handicap), round-robin schedule of 6/9/18-hole four-ball matches
            worked out from the cards, flight tables (win 1, halve ½, then holes up), shoot-out winner (migration 0056)
      - [x] b. Shamble (like four-ball), scramble and alternate shot (one score per team on the card) (migration 0057)
- [x] 5. Live pace-of-play map (where each group is, against its tee time)
- [ ] 6. AI recaps: event and season summaries with awards, posted to chat
- [ ] 7. USGA GHIN: look up a player's official index and course ratings, and post scores. GHIN's API is only for
      approved partners: needs an application to the USGA (and maybe the Alabama Golf Association) before it can
      be built; course and handicap lookup first, score posting once approved

## Batch 6 — everyday golf app, like TheGrint / 18Birdies (commissioner 2026-12-06)
Goal: players use the app for every round, not just tour events: GPS, scores, stats and a handicap without GHIN.
Builder's Goose Pond Lake Course test (2026-12-06): OpenGolfAPI has no Lake Course (only Plantation, and its card was
wrong), so the scorecard came from the club; the outline is OpenStreetMap relation 3303849 (tees, greens, fairways, no
hole numbers; matched by hand, holes 5, 7, 9, 10, 11, 14, 15 have alternate tees, 14 least sure); elevation from USGS
3DEP 1 m; weather from api.weather.gov (grid HUN/82,37) with Open-Meteo as backup. Results are on the commissioner's
computer (elevation sheet, tee/green matches) for seed data. Proposed order, ask before each:
- [x] 1. Course map setup (2026-12-06, migration 0060): the commissioner corrects the scorecard (exists), links the course outline, taps tee and green
      for each hole on a map; elevation for each tee and green saved once from USGS. Goose Pond Lake loaded from Builder's
      files. Credit wherever map data shows: "© OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI".
- [x] 2. GPS on the scorecard (2026-12-06, no database change): distance from the phone to the front, middle and back of the green, plus "plays like"
      with the elevation change. Works in tour events too.
- [x] 3. Everyday rounds (2026-12-06, migration 0061): any player starts a round on any course, alone or with friends, outside tour events.
- [x] 4. League handicap (2026-12-06, no database change; named "League handicap", 3 rounds, 9-hole rounds count) for players without GHIN: World Handicap System math (best 8 of the last 20 score differentials
      from course rating and slope) over tour and everyday rounds. Called "League handicap" or "Club handicap", never
      "Handicap Index"; GHIN players keep theirs.
- [x] 5. Weather (2026-12-06, migration 0062): forecast on the event page, scorecards (weather now), tee-sheet email and round start;
      the weather each round was played in is saved. National Weather Service by course location and date, Open-Meteo as backup.
- [x] 6. Stats (2026-12-07, migration 0063): putts, fairway, penalties, bunker, up & down on everyday rounds (own row);
      My stats page (scoring from tour + everyday rounds, GIR worked out, last 20 rounds, last 5 vs before).

## Batch 7 — open to everyone, like TheGrint / 18Birdies / Golf GameBook (commissioner 2026-12-07, from 66 screenshots)
Order agreed 2026-12-07; ask before each. Builder is checking free APIs for steps 6–7 (OpenStreetMap golf shapes via
Overpass, sharper satellite imagery, GolfCourseAPI per-tee yardages); findings go in HANDOFF.
- [x] 1. Players without a club (commissioner: anyone can sign up; a player can be on several clubs' rosters; a club
      sees League handicap + the rounds behind it, not detailed stats; both ways: club invites and player asks to join)
      - [x] a. Open sign-up (2026-12-07, migration 0064): "New here? Create an account" on the sign-in page (name +
            email). Not on the tour roster (players.on_tour = false): tabs Rounds / Stats / Me; tour pages, event
            sign-up, chat, follows and side-game opt-ins are tour-only; friends added to rounds by name. Commissioner's
            Players page lists the roster only, with a count of self sign-ups.
      - [x] b. Clubs and rosters (2026-12-07, migration 0065; commissioner: anyone may ask to start a club, a
            commissioner approves; each club has its own admins): My clubs page (invites, your clubs, find a club and
            ask to join, start a club, "Clubs can find me" switch, commissioners approve new clubs); club page (asked
            to join → Let in, invite by name, roster, make admin, remove); admins open a member's League handicap and
            scores. The tour is the first club: joining it = on the tour roster (kept in step both ways).
- [x] 2. Friends and a feed (2026-12-07, migration 0066; commissioner: follow like now, with followers and following
      lists; feed = people you follow; likes and comments). Feed page (me + people I follow: finished tour and
      everyday rounds that count for the handicap, score, to par, best hole, counts, played-in weather; like,
      comment, delete own / on own round / commissioner). Player page /players/[id] (handicap, followers/following
      lists, follow, recent rounds). Following open to everyone; suggestions add "played a round with you" and
      "on a club with you". Feed tab for self sign-ups; Feed button on Home and Me for tour players.
      Not built: live score sharing (later, with phone notifications).
- [x] 3. App styles (commissioner 2026-12-07; 0067, Me page picker, saved per person plus a cookie for signed-out screens; the TV board stays Retro): each person picks their own; Retro sports game (now), Classic
      country club (dark green and cream, serif), Dark mode (plain black), Apple style (2026-12-07, 0083: like an iPhone app, iPhone blue #007AFF, grey
      grouped rows, white second buttons with blue text; light by day, dark when the phone is). A club-wide default only if asked.
- [x] Other groups out today (Stephen's friend, 2026-12-07; 0084, 0085): everyday groups playing any game at the
      same course on the same day that share a club or the tour, and the groups in the same tour round, see each
      other at the bottom of the scorecard: players, thru, one line per game ("Skins: Sam 3, Lee 1 · 2 carried",
      "Wolf: Sam +4", tour: each player to par) and the last hole's best score. One tap sends a reaction: 🔥 👏 😂 🐺
      💸, a ready-made needle, or a typed message (60 characters). The group that gets it sees a pop-up, a list,
      and the reactions go with the round in the feed. Tour groups react as their group (the scorecard has no
      account). Groups just keeping score, with no game, don't show.
- [x] Handicap percent (Stephen's friend, 2026-12-07; no migration): skins, Nassau, best ball, Stableford, Vegas and
      wolf ask for a Handicap % (0–100, 100 by default) and off the low man (yes/no) under net. The setup shows what
      each player plays off; the board says "Net at 80%, off the low man". Everyday games only, not tour events.
      Shamble keeps its own percent; scramble has team percents.
- [x] Club weekly money games (Stephen's friend, 2026-12-08; 0086): any active club member sets one up on the club page
      (name, day, course, buy-in, pot pays skins / low places / both with a skins share, places %, net or gross with
      the handicap percent and off the low man). The organizer and club admins can change or stop it. Members sign up
      each week until they tee off, then play 18 at that course in the app with anyone; every group's round counts
      toward one pot. Skins across the field (lowest alone wins, no carry-overs); places pay finished rounds, ties
      split; every cent is paid. Live results, past weeks, and a season money list after buy-ins. The app only keeps
      track; cash changes hands at the club.
- [x] Commissioner override (Stephen, 2026-12-08; no migration): "Lock without signatures" on a card (Admin › card)
      and "End event anyway" on the event page under Unsigned cards, which locks every unsigned card and finalizes.
      A reason is required and goes in the card's history. For each player with missing holes the commissioner
      picks Mark WD or Count as is (a player missing holes gets no points either way). The card then says "Locked by
      commissioner". Match play cards lock as is; an undecided bracket still blocks finalizing (award a forfeit).
- [x] Fix: a Break goal set in the evening (after 6 pm Central) now counts that evening's round.
- [x] Getting around (Stephen, 2026-12-07; no migration): the bottom tabs float as a rounded bar with the current tab in a
      soft bubble, in every style, and a round Play button beside them starts a round from any page. A menu button
      (top right, where the house was) slides in a side menu: your profile, then Home, My stats, Goals, Trophy room,
      My rounds; Clubs, Friends, Chat; Admin for commissioners (no longer a sixth tab). A back arrow (top left) on every
      page but home and the tabs: to the page you came from, or the page above when opened straight from a link.
- [x] Name (commissioner 2026-12-07): the app is Golf Format Club. Tour members see the tour's name at the top
      (a commissioner renames it on Admin), club members their first club's, everyone else Golf Format Club; Golf Format
      Club at the bottom of every page; the sign-in page shows the last tour or club used on that phone. No migration.
- [x] 4. Games in everyday rounds, in this order: Stableford, skins, Nassau, best ball, scramble, wolf, Vegas, Shamble.
      Settle up shows points; a group can set $ per point/skin/match, and then it shows who owes whom too.
      - [x] Stableford (0068 casual_round_games): standard points unless the group changes them; net and gross both
            shown, the group picks which settles up; strokes per player (guests typed in); $ a point or points only.
      - [x] Skins (0069): carry over or lost (asked at setup), net or gross, a set amount a skin or a pot split by
            skins won, or skins only.
      - [x] Nassau (0070): every pair plays front, back and total; match or stroke play; net or gross; presses at
            2 down if the group allows them (to the end of that nine); $ a bet or points only; 18-hole rounds only.
      - [x] Best ball (0071): two teams (picked or random), best ball or best 2 balls, match play or total score, net
            or gross; each loser pays $ a player split among the winners, or points only.
      - [x] Scramble (0072, casual_game_scores): teams of any size (round players plus people typed in by name), one
            score a team a hole; no handicap or a share of handicaps (20/15/10/5 by default); optional minimum drives
            with whose drive was used; one team plays par, 2+ teams total score (or match play with exactly 2);
            $ a player split among the winners. A scramble-only round can finish (it doesn't count for handicaps).
      - [x] Wolf (0073): 3–5 players (rounds now take up to 5); order set or random; partner after tee shots, lone ×2,
            blind ×3 if allowed; last place is the wolf on the last two holes if picked; net or gross; $ a point.
      - [x] Vegas (0074): 4 players, two teams of two (picked or random); same partners or change every 6 holes; birdie
            flips, eagle flips or no flip (real score; both teams = no flip); 10+ goes first, cap at 9 or cap at double
            par; net or gross; $ a point or points only.
      - [x] Shamble (0075): two teams (picked or random, 2+ each) or one team v the course; Stableford (tour points
            8/6/4/2/1/0, editable), total strokes or match play (two teams); best 1 or best 2; gross or net at a share
            of handicap (75% default); drives not tracked, tracked, or a minimum each; optional 4-club honor rule;
            $ a player or $ a point/stroke/hole, or points only.
- [x] 5. Trophy room (2026-12-07, migration 0076; commissioner: both a player's own room and a records board, every
      option, trophy cards, ask before posting). /trophies (Me › Trophy room) and /players/[id]/trophies: records (lowest
      gross and net, best to par, for 18 and 9; most birdies and pars in a round; fewest putts), holes-in-one and eagles,
      best at each course, counts (rounds, holes, aces, eagles, birdies, pars, courses, tour wins and top 3s from
      season points, game wins by game), streaks best and current (pars or better, birdies, bogey-free rounds, rounds
      under a number the player sets, tour events in a row); All / Tour / Everyday. Records board /trophies/board: the
      tour roster or one of my clubs, top 3 on each record. New records, aces and eagles from the last 30 days ask
      "Share to your feed?" (Share / Not now); shared ones show on that round in the feed.
- [x] 6. Better score entry (2026-12-07, migration 0077; commissioner: every option, a Simple / Full switch, practice
      counts for stats). Each player picks Simple (putts) or Full on the card, saved for them. Full: first putt and
      putt made (quick ranges or typed feet), fairway left/hit/right/short/long, green hit or missed which way, penalties
      by type (OB, water, unplayable, lost ball, other, or none), fairway and greenside bunkers, up & down / sand save.
      Practice round (at the start or on the card, either way): stats only, not handicap, trophies or the feed. Whole
      card (start form, or "Whole card" on the card; a past date always uses it): every hole for every player on one
      page, my putts optional, Save and finish; no played-in weather for a past round. My stats: misses short/long,
      greens missed by side, penalties by type, bunkers, first-putt length with 1-putt and 3-putt % by length, putts
      made (average, longest).
- [x] 7. Hole map (satellite, tap to measure, distance arcs, front/back of green, hole notes). Done (0078_hole_map.sql):
  full-screen map from the GPS box on everyday and tour cards; USGS NAIP imagery only (credit line under the map),
  turned tee at the bottom and green at the top; tap or drag a target (yards to it and on to the middle); rings every
  50 yards from you, or the tee when you're not on the hole; front/middle/back from OSM green outlines, else
  commissioner-placed front/back points; reach/carry for bunkers and water; Hole and Green views; private hole notes.
  Commissioner: Admin › Courses › Course map › "Bring in outlines from OpenStreetMap" (Overpass), Front/Back buttons.
- [ ] Course library (Stephen, 2026-12-07, separate effort, with step 8 and Builder): add courses state by state, each
  state split into 4 to 8 parts, a batch each week; check each course still exists and catch new ones. Order:
  Alabama, Panama (the country), Georgia, Missouri, South Carolina, then the rest of the Southeast, then the Midwest.
  Built 2026-12-07 (0081_course_library.sql): Admin › Courses › Course library. Stephen's answers: names from both
  OpenStreetMap and a hand-made list (src/data/courseLibrary), checked against each other; Alabama in 7 parts by region
  (Huntsville area, North, Birmingham, East, West, Montgomery and Wiregrass, Gulf Coast), one a week from Dec 7; all
  courses (public, private, military, resort); added straight into the app; a closed course is hidden from Start a round,
  past rounds kept; runs on its own each week (the 15-minute scheduler, 20 lookups a day, about 10 courses a day, on the
  free plan; Builder can upgrade the plan if a part takes longer than a week). Next states need their hand-made list in
  src/data/courseLibrary before their first week.
  Panama (Stephen, 2026-12-07): one part; both names kept, Spanish with English in brackets, e.g. "Club de Golf de
  Panamá (Panama Golf Club)". GolfCourseAPI has Panama (by country; province numbers as states, so the app shows
  "Panama"). Georgia's list is written, 7 parts.
  Order changed (Stephen, 2026-12-08: Savannah for New Year's, Panama on Jan 14): AL 1 Dec 7, AL 2 Dec 14,
  GA 1 Savannah and the coast Dec 21, GA 2 South Georgia Dec 28, Panama Jan 4, AL 3–7 Jan 11 to Feb 8,
  GA 3–7 Feb 15 to Mar 15 (Atlanta north, Atlanta south and west, mountains, Athens/Augusta/Oconee, Middle
  Georgia and Columbus). The queue runs the part whose week came first. Next list to write: Missouri (starts
  Mar 22), then South Carolina.
- [x] 8. Course finder (nearest, 18/front/back, recommended tee, history at the course). Done (0079_course_finder.sql):
  on Start a round. Starred courses first, then nearest (📍 once; remembered), filter by name, "Search all US courses"
  (GolfCourseAPI) and Add for everyone (tees with rating, slope, par, stroke index, yards, location; a same-name course
  is linked, not doubled). Chosen course: tees with one recommended for my handicap (about 6,900 yds at scratch, 55
  shorter a stroke; by rating when no yards; women's tees only if nothing else), 18 / Front 9 / Back 9 with par and
  yards, My history here (best and average 18, best 9, last played, my average on each hole, my notes, best 18 of
  people I follow). Locations and yards for existing courses are looked up from GolfCourseAPI (2 a page view after
  it's sent, each course once a month; Admin › Courses › "Look up locations and yards" does 8). Limits per player a
  day: 8 searches, 3 adds (the free plan has about 35 calls a day for the whole app).
- [x] 9. Goals (target handicap; fairways, greens, putts, up-and-down targets). Done (0080_goals.sql): /goals page.
  Kinds: handicap, scoring average, break a score, fairways, greens, putts, up and down, three-putts, penalties.
  Judged on last 5/10/20 rounds or this season; practice rounds left out or counted; optional deadline. Up to 3
  suggestions from my stats (one tap to add). Shown on Me and My stats. Private: only I see goals. A reached goal
  becomes a card in my Trophy room and asks once before going on my feed.
Left out unless asked: strokes gained, AI coach, swing videos, green reader, collectibles, paid tiers.

## Requests from the commissioners (2026-12-06, after the Season Championship)
- [x] Drag-and-drop tee pairings (Dave) — done 2026-12-06: drag to a group to move, onto a player to swap, Undo,
      page scrolls near the edges; tap-and-Move still works. No database change.: move a player from one tee time to another by dragging, for last-minute
      changes, on the commissioner's tee sheet / groups page. Phone-friendly (press and hold, then drag), with
      undo; respects locked/started cards.
- [x] Sign the scorecard with your finger (Dave) — done 2026-12-06: PIN, then sign in the white box; Sign stays off
      until both are done; the signature shows on the signed card. The commissioner signing for a player needs no
      signature. Database: 0051_signature_ink.sql.
- Rain-called rounds: already built (0043). Admin event page › Event changes › Rain / storm › "Front 9" or "The holes
  every player finished". Commissioner asked 2026-12-06 after the final round was called after 9; check it worked.

## Later — other leagues (idea, 2028 or after; nothing decided)
The commissioners may open the app to other leagues one day, so keep tour-specific things
(name, shield, poster art, champions, points tables) out of shared code where it is cheap to.
- A product name not tied to Huntsville: leading choice **Golf Format Club**, said in full (the letters
  "GFC" are already used by the golf charity Golf Fights Cancer, so not "GFC" alone; check the name,
  web address and app stores are free before committing); then
  a web address on that name and email from it (RUNBOOK part 4).
- Each league its own name, logo, colors, players, seasons and points tables; its own commissioners.
- A way for a new league to sign up; one league's data never visible to another.

## Not planned
Card payments, sponsors, polls. (Side games moved to Batch 5.)

## Confirmed tour rules (see also the design doc and RUNBOOK)
Index-based handicaps by default; 4-digit PIN signing; play-in cut counts registered players;
commissioners may sign for both players (logged); event settings and course numbers editable
after play with confirm + log; groups can change scorer themselves with PIN; reminders at 6 PM.

## Hole map motion (Stephen, 2026-12-07)

Built 2026-12-07 (swipe down to close: yes). lib/motion.ts, HoleMap.tsx; e2e hole-map.spec checks the glide, swipe and Reduce motion. Rules: no motion without a reason; entrances, exits and taps get their own timing; follow the finger;
nothing the user waits on runs past 400ms; springs for what the user touches, easing for what the app does; honour
"Reduce motion". No new library (a small spring helper plus CSS).

| # | Element | Trigger | Motion | Timing |
|---|---|---|---|---|
| 1 | Map opens | App | Grows out of the GPS box | 280ms ease-out `cubic-bezier(.2,.8,.2,1)` |
| 2 | Map closes (✕) | App | Shrinks back into the GPS box | 180ms ease-in `cubic-bezier(.4,0,1,1)` |
| 3 | Swipe down on the top bar (past a third, or a flick, closes) | Finger | Follows the finger; on release closes or springs back with the swipe's speed | Spring k400 d38 |
| 4 | Target dragged | Finger | Exactly under the finger | none |
| 5 | Target tapped to a new spot | Finger | Glides from the old spot, line follows; numbers change at once | Spring k500 d32 (~250ms) |
| 6 | Buttons | Finger | 96% on press, spring back | 60ms in, ~200ms spring out |
| 7 | Hole ↔ Green | App | Zoom between views; old photo stays, sharp one fades in | 350ms ease-in-out `cubic-bezier(.45,0,.2,1)` |
| 8 | Satellite photo loads | App | Fade in, never blocks | 180ms ease-out |
| 9 | Blue dot on a new GPS fix | App | Glides; snaps if over 30 yards | 300ms ease-out |
| — | Yard numbers, rings, bunker labels, note box | — | Don't move | — |

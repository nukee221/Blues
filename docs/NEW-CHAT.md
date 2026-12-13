You're picking up work on the Golf Format Club app (huntsville.golfformatclub.com). It's a Next.js 15 app on Supabase, in repo nukee221/blues, with the app in apps/web. Read docs/HANDOFF.md first: it has the full history, the commands and the open items. Read .claude/skills/README.md before using /triage or /prototype.

How I work (Stephen, the commissioner):
- I'm not a programmer and I'm colorblind. Never tell things apart by colour alone.
- Keep replies short and plain. Send phone-size screenshots of each change.
- Before building a step, ask me its questions with the question buttons.
- Commit and push to branch claude/golf-league-app-jftcbi, which deploys the live site. If a push is rejected, run `git fetch origin claude/golf-league-app-jftcbi && git merge --no-edit FETCH_HEAD`, then push again.
- Builder (the bot) runs database migrations on live. Name each new migration file for Builder, and add a note to docs/HANDOFF.md every time.
- Before saying something is done, run the type check, the unit tests and the e2e tests for what changed.

Rules that must not change:
- GOLFCORE_API_KEY and GOLFCOURSE_API_KEY are server-only. Never log them, commit them or send them to the browser. Keys go in Vercel env only, never in chat or code.
- Use USGS imagery only. No Esri key in code. Don't buy GolfCore hole GPS data.
- Keep the credits "Course data from GolfCore" (linking to the course's GolfCore page) and "© OpenStreetMap contributors". No resale or redistribution of GolfCore data.
- Don't pull TheGrint, 18Birdies or GHIN data through reverse engineering or private APIs. Never store members' passwords for other sites.
- Read any third-party skill or code in full before adding it.
- Keep players' private details out of outside services.
- No analytics, tracking, ads or tracking cookies without Stephen's yes. Keep as little data as possible; nothing is saved or sent (payments included) until the person taps to do it. The privacy page (/privacy) must match what the app does: update it with any change to what is kept or shared.
- Security headers live in apps/web/next.config.ts (no framing, HSTS, nosniff). Keep them.

Where things stand:
- Settle up with Venmo / Cash App is live (Builder ran 0091). Players add their @handle under Me › Venmo / Cash App. My bag has mini driver, 4 wood, 7 hybrid and chipper (0092 live).
- Terry and Mike's bugs are fixed (Stephen, Dec 13; issues #1, #2 closed). The app is faster: website moved to Cleveland next to the database, and pages ask the database in parallel.
- You offered a "ready for the whole world" launch check covering data safety, lots of users at once, and monthly costs. Ask me before starting it.
- For later:
  - GPS steps 3–4 done Dec 13 (0093 run). Tracing: Huntsville CC and Goose Pond – Plantation done (Builder).
  - Course library: listed parts only (AL, GA, Panama), about 30 calls a day; GolfCourseAPI terms forbid bulk loading. A new state's list only when Stephen adds one for a trip (Missouri, South Carolina on hold)
  - Postmark: dropped Dec 13 (Resend works). If emails stop arriving on busy days, check the Resend free limit (100 a day)
  - Club suggestions live (0094 run). Dec 13: wedge 9:00 / 10:30 swings, and the "Round in play · Back to it" bar above the tabs
  - More speed (see HANDOFF "Speed"): (1) done Dec 13 (game Start/Save/Stop and Practice round save in the background); (2) done Dec 11 (tabs load in the background); (3) done Dec 11 (5 minutes); also Dec 12: home opens from a saved copy, fills in as it loads, smaller pictures; Dec 13: event page, leaderboard and Admin › event 2–2.5x faster, leaderboard/Watch download 183 → 120 kB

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

- Ask before every push, and push only after my yes. If a stop hook says "push", answer that the work is saved and waiting for my yes.

Where things stand (end of Dec 13, 2026):
- Done Dec 13 (details in HANDOFF): Spanish (all 3 steps); launch check; Still open? Keep button; course library New name and Remove for any course; Find friends on Me and Followers/Following; phone walk-through fixes; privacy page /privacy (email shows only after "Show email"); Delete my account (league scores stay as "Former player"); sign in with the emailed code (live sends 8 digits, box takes 6–8); home-screen name and icon; security headers and dependency fix; no-tracking rule; full-card own-ball match-play rounds count in stats, League handicap and trophies.
- Waiting on Stephen: remove Golf Panama (course library › Panama › Remove); a Spanish speaker's review.
- Waiting on Builder: rotate the Resend email key; report database size and Vercel usage.
- Next, Stephen to pick: start the Apple and Android apps (with push notifications), or a phone walk-through of the commissioner/admin screens.
- Money in the store apps: leave dollars, pots, Calcutta and Venmo as they are; if Apple rejects for betting, hide them in the store apps only.
- January 1, 2027 (reminder set): paid-plans talk. Draft and Stephen's answers in docs/PAID-PLANS.md (clubs and players both pay; payments by Stripe and app stores; easy cancel; 1–2 week trial; prices open). Vercel Pro $20/mo needed once charging; Supabase Pro $25/mo for backups.
- For later:
  - Course library: listed parts only (AL, GA, Panama), about 30 calls a day; GolfCourseAPI terms forbid bulk loading. A new state's list only when Stephen adds one for a trip (Missouri, South Carolina on hold).
  - Resend free limit is 100 emails a day; if emails stop arriving on busy days, check it.
  - A rare React #418 page warning on /events, seen once in tests, never reproduced.

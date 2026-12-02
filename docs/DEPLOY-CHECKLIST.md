# Golf league app: everything left to do (handoff checklist)

Written 2026-12-01 for whoever picks this up next (a person or an AI helper). Self-contained: read
this first, then `docs/RUNBOOK.md` (full deploy guide), `docs/ROADMAP.md` (plan) and
`docs/HANDOFF.md` (code notes).

**Never put a key or password in chat, in code, in a commit or in a screenshot.** Keys are typed
straight into the Vercel or Supabase settings pages by the owner.

---

## 1. What this is

- A phone-first web app for running a golf tour: events, registration, pairings and tee times,
  live scorecards with PIN signing, leaderboards, match-play brackets, season points standings,
  emailed tee sheets and evening-before reminders. Built for the Huntsville Golf Tour; the product
  may later be offered to other leagues as **Golf Format Club** (domain `golfformatclub.com`, owned).
- **Code:** GitHub `nukee221/Blues`, branch **`claude/golf-league-app-jftcbi`** (the default branch,
  and the one Vercel deploys). pnpm monorepo: `apps/web` (Next.js 15 App Router, TypeScript,
  Tailwind) and `packages/scoring` (pure golf rules). Node 22.
- **Database and sign-in:** Supabase (Postgres + email magic-link auth). Schema in
  `supabase/migrations` (0001–0013); `supabase/production-setup.sql` is all of them in one file.
- **Hosting:** Vercel, project `blues-web`, live at **https://blues-web.vercel.app**.
- **Email:** Resend (not set up yet). **Course lookup:** GolfCourseAPI (optional).

## 2. Already done

- [x] Batch 1 of the app built and reviewed: all unit, integration, database and end-to-end tests pass.
- [x] Domain `golfformatclub.com` bought at Cloudflare (auto-renew on; nothing pointed at it yet).
- [x] Supabase project `golf-format-club` (East US, Free plan). Data API on, "grant API access to new
      tables" on, "RLS on new tables" on.
- [x] Database set up (`production-setup.sql`), starting data loaded (`seed-production.sql`: 2027
      season, Cherokee Ridge Country Club blue tee, three points tables). Check query returned 21
      tables / 21 with row-level security.
- [x] The three commissioners added to `public.players` with `is_commissioner = true`.
- [x] Vercel project deployed from GitHub, Root Directory `apps/web`.
- [x] Vercel environment variables set:
  - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project-id>.supabase.co` (nothing after `.co`), type **Config**
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = Supabase anon/publishable key, type **Config**
    (Vercel refuses `NEXT_PUBLIC_` variables as "Secret")
  - `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `GOLFCOURSE_API_KEY`, `APP_URL` = `https://blues-web.vercel.app`, type Secret
- [x] Site loads: `/` redirects to `/login`, and the sign-in page renders.
- [x] Sign-in works (email link lands in the app).

## 3. To do now, in order

### Step A: fix sign-in — DONE (2026-12-01: the service-role key in Vercel had been cut short when pasted; replaced it and redeployed)

**Symptom:** entering a commissioner email and tapping "Email me a sign-in link" shows
"Could not send the link. Try again."

That message appears for any server error in `apps/web/src/actions/login.ts`, which:
(1) looks the email up in `public.players` with the service-role key, (2) creates the auth user if
missing, (3) calls Supabase `signInWithOtp` to email the link.

1. In Supabase **Authentication > URL Configuration**, make sure these are saved:
   - **Site URL:** `https://blues-web.vercel.app`
   - **Redirect URLs:** `https://blues-web.vercel.app/auth/callback` and
     `https://blues-web.vercel.app/auth/confirm`
   In **Authentication > Email Templates > Magic link**, the link must be
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (not
   `{{ .ConfirmationURL }}`, which email previews can use up). After tapping the
   email, the person taps **Sign in** on the site to finish.
2. Try signing in once, then open **Vercel > blues-web > Logs** (runtime logs) and read the newest
   red line on `/login`:
   - **"Invalid API key" / JWT error** → `SUPABASE_SERVICE_ROLE_KEY` has the wrong value. Replace it
     with the **service_role** (or **secret**) key from Supabase **Project Settings > API Keys**,
     save, then **Deployments > ⋯ > Redeploy**.
   - **"[login] magic link send failed: …"** → Supabase's email sending failed; the text after the
     colon says why (often the built-in sender's limit of a few emails an hour, or an SMTP setting).
     Step B fixes email for good.
   - Anything else: read the message; the code path is `src/actions/login.ts`.
3. Check the email typed matches `public.players.email` exactly
   (`select name, email from public.players;` in the SQL Editor).
4. **Done when:** the link arrives, tapping it lands in the app, and **Admin** shows in the bottom bar.
   The person then appears in Supabase **Authentication > Users**.

Don't tap "send" more than two or three times an hour while Supabase's built-in email is in use.

### Step B: email on golfformatclub.com (RUNBOOK part 4) — DONE 2026-12-01
Resend domain `golfformatclub.com` verified; Vercel has `RESEND_API_KEY` and
`MAIL_FROM` = `Huntsville Golf Tour <noreply@golfformatclub.com>`; Supabase custom SMTP uses Resend
(sender `noreply@golfformatclub.com`, name Huntsville Golf Tour).
- [ ] Confirm a sign-in link arrives from noreply@golfformatclub.com, and one for a second commissioner.
- [ ] Replace the Resend key (it appeared in screenshots on the builder's computer): new key in Resend →
      Vercel `RESEND_API_KEY` + redeploy → Supabase SMTP password → test sign-in → delete the old key.

Original steps, for reference:

1. Sign up at **resend.com**. **Domains > Add domain**: use a sending subdomain such as
   `mail.golfformatclub.com` (or the root domain).
2. Resend shows DNS records (MX, TXT/SPF, DKIM). Add them in **Cloudflare > golfformatclub.com > DNS**
   exactly as shown (for Cloudflare, set the proxy toggle to **DNS only / grey cloud** on these
   records). Wait until Resend says **Verified**.
3. Resend **API Keys > Create**. Put it in Vercel as `RESEND_API_KEY` (Secret). Also add
   `MAIL_FROM` = `Huntsville Golf Tour <noreply@mail.golfformatclub.com>` (must be on the verified domain).
4. Supabase **Authentication > Emails > SMTP Settings**: enable custom SMTP. Host `smtp.resend.com`,
   port `465`, username `resend`, password = the Resend API key, sender = an address on the verified
   domain, sender name "Huntsville Golf Tour".
5. Vercel **Redeploy**. **Done when:** a sign-in link arrives from the new address, and a tee sheet
   sent from Admin reaches a player who is not the owner.

### Step C: the evening-before reminder timer (RUNBOOK part 3) — DONE 2026-12-01
pg_cron job `hgt-reminders` calls https://blues-web.vercel.app/api/cron/reminders every 15 minutes with
a new CRON_SECRET (set in Vercel and the job only; nobody needs to keep it). First run answered
`{"rounds":0,"emails":0}`. To change the secret or address later: `select cron.unschedule('hgt-reminders');`,
set the new secret in Vercel and redeploy, then schedule again as below.

Original steps, for reference:

1. Supabase **Database > Extensions**: enable **pg_cron** and **pg_net**.
2. SQL Editor, with the real `CRON_SECRET` typed in by the owner (never pasted into chat):

   ```sql
   select cron.schedule(
     'hgt-reminders',
     '*/15 * * * *',
     $$ select net.http_get(
          url := 'https://blues-web.vercel.app/api/cron/reminders',
          headers := jsonb_build_object('Authorization', 'Bearer YOUR-CRON-SECRET')
        ) $$
   );
   ```
3. Check: `select * from cron.job_run_details order by start_time desc limit 5;` shows runs succeeding.
   If the app address ever changes: `select cron.unschedule('hgt-reminders');` and run step 2 again.

### Step D: checks and first use (RUNBOOK parts 5–8)

- [ ] Each commissioner signs in once and sets a signing PIN under **Me > PIN**.
- [ ] Add a photo and home club under **Me** (optional).
- [ ] Check the seeded points tables against the PGA Tour's published FedExCup table (RUNBOOK part 7).
- [ ] Add more courses under **Admin > Courses** ("Look up a course" uses GolfCourseAPI, about 35 lookups a day).
- [ ] Create a test event, publish it, register, make groups, send the tee sheet, score a few holes
      on a phone with the group code, sign the card, check the leaderboard. Delete or finalize it after.
- [ ] Add the rest of the roster under **Admin > Players** when ready.

### Step E: later (optional)

- [x] (done 2026-12-02: huntsville.golfformatclub.com) Use the real domain for the app too: Vercel **Settings > Domains > Add** e.g.
      `huntsville.golfformatclub.com`, add the CNAME it shows in Cloudflare, then change `APP_URL`,
      the Supabase Site URL and redirect URLs (`/auth/callback` and `/auth/confirm`), and the reminder timer URL (step C) to the new address,
      and redeploy.
- [ ] Rename the Vercel project from `blues-web` if wanted (the address stays until a domain is added).
- [ ] Supabase's Free plan pauses a project after about a week with no activity; upgrade to Pro
      before the season if pausing becomes a problem.
- [ ] Turn on two-factor sign-in for the Vercel, Supabase, Cloudflare, Resend and GitHub accounts.

## 4. Code follow-ups (for a developer or AI working in the repo)

- [ ] **Explicit database grants:** add migration `supabase/migrations/0014_explicit_grants.sql`
      so the schema doesn't rely on Supabase's "grant API access to new tables" checkbox. Reproduce
      exactly the privileges the current migrations end with (keep the column limits on `players`,
      `groups`, `registrations`; keep `pin_attempts`, `pin_blocks`, `player_photos`, `pairing_rules`
      service-role only). Rebuild `supabase/production-setup.sql` afterwards.
- [ ] Small known issues are listed in `docs/KNOWN-ISSUES.md` (none block the trial).
- [ ] Next features: **Batch 2** in `docs/ROADMAP.md` (shamble, best ball, Stableford, quota, 36-hole
      events, phone-number login, etc.), target the Masters in April 2027.

**Working rules in this repo:** one small step at a time; tests first where there is logic;
`pnpm -F web test <file>`, `pnpm -r typecheck`; never edit an old migration, add a new numbered one;
server actions return `ActionResult` codes; commissioner changes write `audit_log`; all times are
America/Chicago; every change gets phone-sized screenshots for the commissioners. Details in
`docs/HANDOFF.md`.

## 5. Accounts involved (owner logs in; no passwords here)

| Service | What it's for | Where it's set |
|---|---|---|
| GitHub `nukee221/Blues` | the code | — |
| Vercel `blues-web` | hosts the app | env vars in Settings |
| Supabase `golf-format-club` | database + sign-in | SQL Editor, Auth settings |
| Cloudflare | owns `golfformatclub.com` | DNS records |
| Resend | sends email (to set up) | API key → Vercel + Supabase SMTP |
| GolfCourseAPI | course lookup | key → Vercel |

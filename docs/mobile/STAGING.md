# Test site setup (for Builder)

**Plan:** free plans only (Stephen, 2026-12-15). No purchases. Production is not touched.

## 1. Supabase test project (free)
1. Create a new project named `gfc-staging` on the free plan, in the same organisation as production.
2. Apply every file in `supabase/migrations/` in order (0001 … latest), the same way as production.
3. Run `supabase/seed.sql`. It contains only made-up players (`player01@example.test` …).
   - Do **not** run `seed-production.sql`.
   - Do **not** copy any production data.
4. Leave Auth email on Supabase's built-in sender. On a new project it only delivers to members of the Supabase organisation, so nothing reaches outsiders.
   - Testers who need to sign in are added as test players with their own address.

## 2. Vercel test environment
1. Set these variables for **Preview** (the branch `claude/determined-curie-wwmvyf`), never for Production:
   - `APP_ENV` = `staging`
   - `PROD_SUPABASE_REF` = the production project's ref (the part before `.supabase.co` in the live URL; public, not secret)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` = the **test** project's values
   - `MAILER` = `fake`, `PUSHER` = `fake`
2. Make sure the Preview environment has **no**:
   - production Supabase keys
   - `RESEND_API_KEY`
   - `FCM_SERVICE_ACCOUNT`
   - `GOLFCORE_API_KEY` or `GOLFCOURSE_API_KEY`
3. Report back before anything is pushed: "Preview env points at the test project."

## 3. What the code guarantees
- With `APP_ENV=staging`:
  - No email is sent and no phone notification is sent, even if keys are present.
  - Every page shows "TEST SITE: made-up league".
  - Every response carries `X-Robots-Tag: noindex, nofollow`.
- If the test site is pointed at the production database, every page and every server write stops with an error (`assertNotProductionData`).
- If `PROD_SUPABASE_REF` is missing, it also stops: it can't prove it isn't production.

## 4. Score revisions migration (step 4)
The new migration is applied here first. Production gets it only after the reviewer and Stephen say yes.

**Check before testing scoring (reviewer finding 5).** Run on the TEST project; all four rows must say `true`:

```sql
select 'scores.revision' as item, exists (select 1 from information_schema.columns where table_schema='public' and table_name='scores' and column_name='revision') as ok
union all select 'casual_scores.revision', exists (select 1 from information_schema.columns where table_schema='public' and table_name='casual_scores' and column_name='revision')
union all select 'score_history table', to_regclass('public.score_history') is not null
union all select 'revision trigger', exists (select 1 from pg_trigger where tgname='scores_zz_revision');
```

The code backs this up: with `APP_ENV=staging`, saving a score without 0097 stops with "missing migration 0097"
instead of quietly using the old rule (production keeps the quiet fallback).


# Response to the independent review of b2e7de3 (2026-12-16)

Branch `claude/determined-curie-wwmvyf`. Not deployed to production. Fix commits: **5c13ac1** (findings 1, 2, 4),
**02c6bed** (findings 3, 5). Each new test was seen to fail on the code before its fix.

## Findings

| # | Finding | What was done | Regression tests |
|---|---|---|---|
| 1 | Queue read failure overwrites saved offline scores | A saved list that can't be read is never written over. Every flush reads it again; once readable it is merged (newest score per hole wins; refused scores kept unless the hole was re-entered since). A damaged (unparseable) copy is kept aside as `<key>_unreadable` before anything replaces it. While unread, the golfer sees the "could not save" warning. | `test/scoreQueue.test.ts`, "when the saved scores cannot be read at start": 5 tests |
| 2 | Same account on two phones overrides by clock | Everyday-round writer is now `player:<id>:<hash>` per phone. The page keeps a random id (`lib/deviceId.ts`); the server stores only 12 hex characters of its SHA-256. Two phones on one account are two writers, so the revision rule applies between them. The same phone keeps consecutive edits (own clock orders its own edits, as for league scorer phones). Pages without an id (cached before this) write as `player:<id>` as before. Privacy page updated. | `test/roundScores.test.ts`, "two phones on the same account": 4 tests; `test/deviceId.test.ts`: 3 tests |
| 3 | Trial URL accepts `https://blues-web.vercel.app` | Replaced the denylist with an explicit allowlist, `APPROVED_TRIAL_ORIGINS` (exact origin, https, default port). It is empty until the test site exists, so no trial build can be made yet. Live addresses (golfformatclub.com and subdomains, blues-web.vercel.app) are refused even if listed. | `apps/mobile/scripts/trial-url.test.mjs`: 6 tests |
| 4 | Player lookup error ignored | The error from the `casual_round_players` lookup now fails the save. Nothing is written, and the phone's queue keeps the scores and retries. | `test/roundScores.test.ts`, "when the player list lookup fails" |
| 5 | Confirm 0097 before revision scoring in staging | With `APP_ENV=staging`, a database without 0097 stops saving with "missing migration 0097" instead of falling back to the old rule. Production keeps the fallback so scoring never stops. A four-line SQL check for Builder is in `docs/mobile/STAGING.md`; it returns `true` ×4 on the local database. There is no staging database yet (no free Supabase slot; Stephen chose not to buy one for now), so it has not been run on staging. | `test/scorecard.test.ts` and `test/roundScores.test.ts`, "on the test site without 0097" |
| 6 | Original findings 01, 05, 06, 07, 08 | **Not done: the list is not in the repository or in the material given to me.** The earlier review message has no numbered findings. Please send the text of 01, 05, 06, 07 and 08. | — |

Also fixed: the one intermittent unit test (`test/courseForm.test.tsx`, Cancel clicked before it was enabled on a
busy run). It now waits for the button, like the browser test fixed earlier (3917bf8).

## Where I differ from the findings

- **Finding 4, "return a retryable failure":** the save **throws** rather than returning `{ ok: false }`. In this app,
  expected refusals are returned and unexpected database failures are thrown (`lib/actionResult.ts`). The other
  database errors in the same function already throw, and the score queue treats a throw as "keep and retry". The
  effect is what was asked: nothing written, scores kept and retried.
- **Finding 2, old pages:** a page loaded before this change has no phone id, so until it reloads it still writes as
  `player:<id>`. Between two such old pages on one account, the old behaviour applies. This lasts only until the next
  page load. I did not add a server-side refusal for missing ids, because that would stop scoring on cached pages.
- **Finding 3:** the trial app cannot be built until a test-site origin is approved in code. I think that is the
  intended effect.

## Test results (this branch, local database)

- Type check: pass. Production build (`next build`): pass.
- Unit tests (Vitest): **1077 passed**, 126 files (3 consecutive full runs green).
- Database tests (pgTAP): **247 passed**, 21 files, on a freshly reset database. `rls.test.sql` counts whole
  tables, so it fails if run after the browser tests without a reset. This is a test-isolation limit, not a product fault.
- Mobile script tests: **12 passed**.
- End-to-end (Playwright, phone size): **31 passed**: in-app, storage-full, scoring-offline, round-offline,
  everyday-round, score-corrections, score-vault, app-signin, password-login, opener, saved-screen, other-groups,
  force-lock, max-score, round-group-edit, round-best-ball, round-in-play, nassau.

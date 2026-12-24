# Known issues and follow-ups (Phase 1)

Collected from the step-by-step reviews and the final whole-build review.
Nothing here blocks running an event; the first list should be done before the app goes live.
(Login rate-limit answers, the `APP_URL` redirect origin, the scorecard offline cache, the event season confirm
and orphaned round rows were fixed in the course-lookup hardening pass.)

## Before the app goes live (small hardening)

- Check the seeded FedExCup points table against the PGA Tour's published table.

## Can wait (reviewers judged these low risk at tour scale)

- Task 7: minor (deferred): visibility helper functions executable by authenticated (oracle, low risk); seed CASE simplification; groups column-grant comment.
- Task 8: minor (deferred): linkPlayerByEmail concurrent no-op returns ok; shouldCreateUser:true creates stray auth users; requireUser select('*') pulls pin_hash; /forbidden is 200 not 403.
- Task 10: minor (deferred): savePlayer update on missing id returns ok; last-commissioner check not atomic; applyHandicapUpdates non-atomic + no dup-id check; stale error banner in PlayersAdmin; applyHandicapUpdates test name vs assertion; single-space paste fallback untested.
- Task 11: minor (deferred): status update + audit insert not atomic.
- Task 12: minor (deferred): registration-open rule duplicated in page and action; audit insert non-atomic; eq mock ignores args.
- Task 13: minor (deferred): no transaction around scores-check+delete; sendBatch partial-chunk failure re-emails; gross null-index snapshot; sendTeeSheet(mailer) exported from 'use server' module; auto-group no confirm.
- Task 14: minor (deferred): server-rejected score stays in scorer's grid/cache (clear cell on reject); asOf across server clocks; updateCachedCell keeps old asOf; saveCachedView lacks groupId check; anonymous code lookups not rate-limited (griefing claim); match label only for 2-player groups; lock check not atomic with score write (T15 to close).
- Task 14b: minor (deferred): test setup calls discard ActionResult (add mustOk helper).
- Task 15: minor (deferred): pin_locked message says "10 minutes" (now escalates) — fix in T16 dispatch; player who scored a signed card undeletable by any role; commissioner session can edit group_players/holes/tees under a signed card; unsigned-card flag not tied to round end.
- Task 16: minor (deferred): never-started/DNF player blocks "Advancing" markers (T17 closePlayIn decides the real cut); "Net" header → "Net to par"; scores query unbounded (1000-row cap ≈56 players); no Live.tsx component test; poll while tab hidden.
- Task 17: minor (deferred): concurrent forfeit+card-result restore can null the winner's label (skip restore on alreadyDecided / guard it); draw repair has no UI button (BracketAdmin hides Draw when drawn); reopen-guard narrow race; awardForfeit doesn't check deadline passed; event-form pre-made rounds unused for matches.
- Task 18: minor (deferred): multi-round stroke event with an empty later round finalizes with 0 awards (should refuse); saveEventTypePoints lacks 2-decimal check; award writes non-transactional; standings query 1000-row cap; missing major row falls back to 500 table (label/flag).
- Task 19: minor (deferred): orphan auth.users for non-roster emails (shouldCreateUser).
- Course lookup / hardening pass: the per-IP sign-in limit is in memory per server instance (blunts bursts only; Supabase's email limit is the backstop); the scorecard worker prunes old `/_next/static` files when a scorecard page sends its list, not at activate (it cannot know the build then); a looked-up tee with a missing value shows 0 in the form until fixed.

## From the course-lookup and hardening review (all minor)

- Removing a round on the event form is not one transaction with the rest of the save; a group
  created in the instant between the check and the delete would be removed with the round.
- The sign-in limit is best effort: per server instance, keyed on the first forwarded address,
  skipped when no address is known. Supabase's own limit is the real backstop.
- In development, `APP_URL=localhost` while browsing on 127.0.0.1 drops the session cookies.
  A malformed `APP_URL` makes every request fail loudly.
- Scorecard offline cache: old static files are pruned on the next online scorecard visit, not
  at once; the "20 most recent" cap may evict by first-saved order.
- Some form tests are occasionally slow enough to fail under heavy CPU load and pass on a rerun;
  give the test setup a longer shared timeout.

## From the Batch 1 review (2026-11-20)

Fixed in the review: the round-2 standings and the event-day "started scoring" count now read
every score (no silent 1000-row cut-off); a never-signed card's tee time is read as Central time
for "first in, last out"; signed-out pages (login, scorecard) no longer pre-load Home in the
background (it only redirects to login, and in the 127.0.0.1 test setup Next rewrites that
redirect to `localhost`, which the browser blocks as another site).

Minor, can wait:
- Fixed after the December 2026 release: reads that stopped at 1000 scores (56 or more players in an event, or 56 or more
  finished rounds for one player). See `docs/AFTER-DEC-RELEASE.md`.
- Past champions are matched to players by name; a renamed player stops matching until
  `src/lib/champions.ts` is updated.
- Pairing rules are best effort: a chain of "plays with" larger than one group cannot all be met;
  Make groups says which ones it missed.
- Any new link to a signed-in page shown on login or the scorecard will raise the same
  127.0.0.1 → localhost browser error in the rehearsal unless it has `prefetch={false}`.

## From the Batch 3 review (2026-12-01, all minor)
- The TV link is only offered on stroke-style events (not match play or Ryder Cup, which have their own boards).
  Anyone with the link sees names, home clubs and (best ball) playing handicaps; "New link" ends an old one.
- Ryder Cup lineups: if a captain and a commissioner submit the same pair turn at the same moment, the later one wins.
- Ryder Cup segment wins are not private follow notes yet (matches, rounds, sign-ups and eagles are).
- Reaction rows are readable by any signed-in player (emoji and who reacted only; private notes' text stays private).
- Seen once in the phone rehearsal, passed on three reruns: a React "page didn't match" warning (418) on `/events`
  in `e2e/opener.spec.ts` (no visible effect). Watch for it in Batch 4.

## From the Batch 2 review (2026-12-01, all minor)
- Changing "Players per team" or partner picks on an event already in progress is saved without the
  "this changes results" confirm (team size only matters when the teams are made, so low risk).
- "Make groups" by handicap and the Teams page "balanced" draw use each player's own index, not a
  handicap override for that event (overrides do apply to every locked-in handicap and card).
- A waitlisted player who is moved up gets an email; one who is moved back (commissioner removes
  them) does not.
- Pods and team match play events still have a round 1 in the form (its course is the default for
  match cards); their event page now hides the empty Leaderboard button.
- Pod and team-match live labels refresh with the page (Pods page on reload; bracket every 20 s).
- Flaky under load, pass on rerun: `courseForm`, `courseLookupUi`, `eventForm` (unit). Fixed: a random-draw
  assumption in `e2e/team-match.spec.ts`.

## From the Batch 4 review (2026-12-02)
Fixed in the review: a player withdrawn mid-event could be put back in a later round's groups (the tee sheet now refuses
them, "Make groups" leaves them out, and their withdrawal choice stands for points even if a card is filled in); a
refused Squabbit import could leave new players or a half-built event behind (every check now runs first, and a failure
removes what the import wrote; imported cards get no scorecard code); setting a max score after scores are in would not
touch the earlier scores (now refused once any score is in); the play-in cut line said "projected" on a rain-shortened
round; removing a spectator ignored a failed sign-in removal; the scorecards download sorted players by tee time only;
the spreadsheet formula guard missed a leading tab or spaces; "Played with" names came in database order.

Kept on purpose: "Winners share 1st and 2nd" gives the runner-up 2nd place in full even though the winners shared it
(that is how Squabbit gave it in 2026; a tie for 1st follows the same rule).

Minor, can wait:
- The React "page didn't match" warning (418) on `/events` came back once in the phone rehearsal (again no visible
  effect; passed on the next two full runs). Nothing on the page depends on the time or the browser; watch for it.

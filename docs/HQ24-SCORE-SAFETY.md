# HQ #24: unsent scores on everyday rounds and league cards (website only)

Local candidate only. Not pushed, merged, deployed or released. No database migration, no server or schema change,
no hostname or routing change.

## Base and scope

- Base: `7161609ac8a688aaada3dbf37f13738eb9a093b4` (last recorded production baseline, through migration 0096). The
  production branch `claude/golf-league-app-jftcbi` was still at this commit when the work started (no superseding
  evidence found locally; live deployment not checked).
- Cards covered: the everyday round card (`CasualCard`, `/rounds/<id>`) and the league group card
  (`Scorecard`, `/c/<code>`). Both use the one score queue (`apps/web/src/lib/scoreQueue.ts`).
- Shared platform: the queue has nothing club-specific. Keys are per card (`hgt_queue_<code>`,
  `hgt_queue_round_<id>`) in the phone's storage for the club's own web address, so every club gets the same
  behaviour and no club's scores mix with another's.
- Not touched: Whole card, GPS, leaderboard, commissioner and format code; server actions; database.

## What changed

1. `ae7e3e0` (cherry-picked whole, after its failing tests `27d16ea`): the phone's storage is used directly (no
   silent in-memory stand-in). Memory is the working copy and storage the backup. When the phone cannot save, the
   score stays in memory, is still sent, saving is retried on every send, and a pinned warning says "⚠ This phone could
   not save N scores. Keep this page open until they send." Refused scores stay listed (also after a reload) until
   the golfer taps "OK, I checked". Both cards.
2. From `5c13ac1`, the score queue part only: when the phone cannot read the saved unsent scores, nothing is
   written over them; they are read again on each send and merged (newest score per hole wins); a damaged copy is
   kept aside (`<key>_unreadable`). The golfer is warned while new scores are held in memory only.
   Not taken from 5c13ac1: the per-phone code for everyday rounds, server score revisions, the server action change,
   the app (ScoreVault) copy.
3. Privacy page (+ Spanish): "Scores on your phone": scores are kept on the phone until they reach us; a refused
   score stays listed until the golfer taps OK; the card's last copy, the hole and unsent hole stats are kept there.
   All of this was already true of the baseline except the refused list.

The server contract is unchanged (same actions, same entries). **Correction (HQ #38):** this file said the server keeps the
newest value per hole. That was true for league cards only. Everyday rounds did not: see HQ38-EVERYDAY-SAVES.md.

## Rollback (outstanding phone queues)

Redeploying the baseline is safe for queued scores: the queue on the phone keeps the baseline's format. Tested: the
baseline queue reads and sends what the candidate left on the phone, and ignores the refused list. What is lost on
rollback: the warnings and the listing of refused scores (they were refused anyway). Scores held only in memory are
lost if the page is closed or reloaded, before or after rollback (the warning says to keep the page open). No
database step.

## Remaining risks (not fixed here)

- Cross-device conflicts are not addressed: two phones scoring the same card or round still end with whichever
  score was entered last.
- Scores held only in memory (phone storage refusing) are lost if the page is closed or the phone kills it; the golfer
  is warned.
- While the phone cannot read its saved scores, those earlier scores are not counted yet: until the phone can read
  them, "Finish round" and signing are not held back by them, and the warning shows only once a new score is held in
  memory. If a card is signed meanwhile, those scores are refused when sent and listed as refused (not silent).
- Before the card finishes loading on the phone (the first moment after opening), a tap cannot reach the queue:
  the everyday card then sends directly without retry; the league card does not record it. Buttons are not usable
  before the page is ready, so this window is very small; not changed.
- Whole card and other score paths are outside this repair.

## HQ #26 follow-up (on top of fdb906d)

- The queue reports `unread` as soon as it is created: the phone could not read scores it saved earlier. Both cards
  show a pinned warning at once (`unread-scores`), even with no new score, and never show "Saved" meanwhile.
- Everyday Finish and league Sign wait while saved scores are unread or unsent: the buttons are disabled, and the
  Finish handler and the Sign submit check again (Finish flushes first). Nothing is cleared.
- Recovery is automatic: the card's 15 s / reconnect flush re-reads, merges (newest per hole) and sends; the warning
  clears and completion is allowed once nothing is unsent.
- Until a card's queue is ready, score inputs are disabled (everyday) or not shown/disabled (league); the everyday
  card no longer sends directly without retry. A changed card ignores updates from the previous card's queue.
- Rollback to fdb906d or 7161609: as above; queue keys unchanged.

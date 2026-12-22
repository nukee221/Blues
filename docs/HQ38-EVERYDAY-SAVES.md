# Newer everyday scores stay (HQ #38)

## What was wrong
- `saveRoundScores` compared times only inside one upload, then overwrote whatever was saved. A phone that sent late
  replaced a newer score and its stats.
- The Whole card sent every filled box with a new time, so a card opened earlier put its old copy back everywhere.

## Which change stands
- One rule: the change made last stands, whatever order changes arrive in.
- The database decides inside the write (`lib/casualScoreWrites.ts`): `UPDATE ... WHERE client_ts IS NULL OR client_ts <
  mine`, or an insert that does nothing when the row exists. No read-then-write step, no new column, no migration.
- Same change sent again: accepted, nothing changes.
- Same time, different scores: the first one saved stays; the other is refused and shown.
- Several holes: each is decided alone. One late hole never blocks the rest.

## What the golfer sees
- A change that lost is never dropped silently. Both cards list it: "Another phone has a newer change. Yours was not
  saved: Hole 5 · Ann · Saved: 6 · Yours: 4", with "Use mine: 4" and "OK, keep what is saved". It survives a reload.
- The Whole card sends only the boxes typed there, with the time each was typed, through the same phone queue as the
  hole-by-hole card. No signal: the changes stay on the phone and go later. Finish waits until nothing is unsent or refused.
- Stats: only the ones changed are sent. A putts-only change never touches the score.

## Wrong phone clock
- The phone sends its own time. More than 5 s ahead or 30 s behind the server: nothing is saved, the server answers with
  its time, the phone corrects every change by the same amount and sends again (`lib/everydaySave.ts`).

## Limits
- A clock wrong by less than that is trusted, so two changes seconds apart can be ordered wrongly. The one that lost is shown.
- One saved time covers a hole's score and its stats (released columns). A score that arrives late after a newer
  putts-only change is refused, and shown. Separate times would need a database change (the tournament branch has one).
- A page left open from before the release keeps its old behaviour until it is reloaded.
- If the phone's clock is wrong, the answer to a save is lost and the page is reloaded, the clock is measured again and
  the retry can differ by the signal delay. A correction made inside that moment could lose.

# A retry never gets a newer time (HQ #48)

## What was wrong (Builder, HQ #47)
- The phone kept only its own clock's time for a waiting edit, and worked out the server's time again on every try.
- It guessed the server's clock as halfway through the request. With 10 s out and 0 s back the guess was 5 s late, so a
  retry after a reload passed a correction made 3 s after the edit: the old 4 replaced the newer 6 and its stats.
- Two more ways to the same loss: a first send delayed on such a signal, and stats still waiting on a hole, which were
  joined to the next edit of that hole and got its newer time.

## Now
- The phone asks the server its time on its own, before the first save after opening the page, and again when the phone's
  clock moves. That question saves nothing.
- The answer's arrival is used, not the halfway point: an edit can look older than it was (by the time the answer took),
  never newer.
- Each edit's server time is worked out once and kept on the phone with the edit before the first try that can save it.
  Every retry, through any reload, sends that same time.
- A newer edit on a hole removes only what it replaces. Stats it leaves alone wait with their own time and go first.
- The hole-by-hole card sends only the stat that was tapped, not every stat that differs from the server's copy.
- "Use mine" and a new edit after a waiting one are always later than what they follow.
- The phone's clock was put back after an edit, so its time can't be known: the edit goes in only where nothing is saved;
  otherwise it is refused and shown. It is saved with the year 2000, which the pace clock ignores.
- No new column, no migration. The rule in the database (HQ #38) is unchanged.

## Limits
- The first save after opening the page takes two requests instead of one.
- On a slow answer an edit counts as older by that delay. If another phone changed the hole inside that time, the later
  edit is refused and shown with "Use mine". Nothing is replaced silently.
- A phone clock that is wrong when the edit is made and is then put right before the first send can't always be noticed.
  If it was fast, that first send can count as newer than it was, by as much as the clock was wrong.
- If the phone's clock was put back while an edit waits, a new edit on that same hole can be ignored until the first one
  is sent. Released behaviour, not changed here.

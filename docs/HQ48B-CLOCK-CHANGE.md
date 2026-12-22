# The phone's clock is put right while a score waits (follow-up to HQ #48)

## What was wrong (Builder, HQ #47: 3A-ii and 3B-iii)
Both need a phone clock that is fast, no signal, and the clock put right before the score is sent.
- If the send came later than the clock had been wrong, the old edit's time looked real. It replaced a newer score from
  another phone, with no warning.
- A newer score entered on the same phone looked older than the waiting one, and was dropped with no warning.

## Now (everyday rounds only)
- Each waiting edit remembers how the phone's clock stood, compared with the page's own running time, which nobody can
  set. Every try to send (every 15 seconds, also without signal) looks whether the clock went back since, and keeps the
  answer on the phone, so waiting longer or reloading does not hide it.
- Such an edit has an unknown time, as in HQ #48: it goes in only where nothing is saved. Otherwise it is refused and
  shown with "Use mine".
- An edit entered after the clock was put right replaces the waiting one. What it does not replace is sent first.
- The Whole card remembers the clock when a box is typed, not when Save is tapped.
- The league card shares the queue but not this: it behaves as before. No new column, no migration, no new package.

## Limits
- If the page is closed, or the phone sleeps, for the whole time between the edit and the moment the clock error has
  passed, the change can't be noticed. The edit can then still count as newer, by as much as the clock was wrong.
- After any step back of more than a second, a waiting edit of a hole that already has a score is refused and shown, even
  when no other phone touched it. The golfer taps "Use mine". Nothing is lost silently.

# Everyday card on a phone (HQ #48 plan, built December 22, 2026)

**What changed:** the order of the hole-by-hole everyday card, so the hole, every player's score and Next come first.
No change to scoring, saving, the score queue or the database. Tournament cards and the whole card are as before.

**Order while playing:** score warnings, then a nudge · course line with **Round menu** · Tee off (before the clock
starts) · hole bar with the pace in words · GPS · players · Prev / Next · my stats · hole grid · hole timer with Nudge ·
weather · totals · games · finish.

- **Round menu** holds Practice round, Whole card, Edit group, My rounds and the date. "Practice round" stays on the course
  line in words when it is on. A finished round keeps its old top, with nothing behind a menu.
- **Changing hole** (Prev, Next, the hole grid) brings the hole bar to the top of the screen. It stops at an unread
  warning or nudge instead, and does not move while a score is typed or the keyboard is closing (`lib/holeScroll.ts`).
- **Quick second tap:** after the page moves, the card ignores taps for 0.4 seconds. Without that, a double tap on Next
  put in a score on the new hole.
- **Scramble, Wolf and shamble** are played in the Games section on every hole, so the timer, weather and my
  stats go below Games then. In a
  scramble the page does not move on Next, because the scores are in the game.
- **Clear of the bottom bar:** `scroll-padding-bottom` on the round page (`globals.css`).
- **GPS:** the same numbers and buttons in less height (`compact`). The course data credit is under Next.
- **Phone text set large (200%):** the GPS numbers, stats rows and score row wrap or shrink to stay on the screen.
- The clock is now four parts sharing one state (`useRoundClock`): `NudgeAlert`, `TeeOff`, `PaceLine`, `RoundClock`.

**Measured,** four players, GPS and clock on, full stats:

| | Before | Now |
|---|---|---|
| Bottom of the first score box, 390 × 664 (bar at 594) | 1,018 px | 464 px |
| Same, 375 × 553 (bar at 483) | 1,070 px | 464 px |
| Hole bar down to the end of Next | 2,340 px | 807 px |

**Different from the plan**
- A warning or nudge at the top: the plan said not to scroll. The card scrolls to the message, so it is seen even when it
  came in while the golfer was further down.
- No scroll animation for anyone, not only with reduced motion: a tap during one could land on the wrong button.
- "← My rounds" moved into Round menu too. The arrow at the top left still goes back.
- The course data credit is under Next, not under the map button.
- The round-in-play bar never shows on a round's own page, so it needed no extra room there.

**Tests:** `e2e/card-layout.spec.ts`. **Rollback:** app only, no migration.

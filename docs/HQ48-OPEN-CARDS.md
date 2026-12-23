# Cards left open through a release keep saving (practice release, Dec 23, 2026)

**The problem:** the practice release (live `3256174` to the new version) showed that everyday cards open during the
switch stopped saving until reloaded, and what was typed on an open Whole card was lost. Next.js finds a server action by
its file, its name and how many inputs it takes; `saveRoundScores` and `finishRound` had each been given one more.

**Now:** both keep the two inputs live has. What was added is its own action: `serverClock` (the server's time, before an
edit is sent) and `endRoundHere` (end a round everyone left). Same rules, same checks, no database change.
`test/openCardActions.test.ts` fails if any of the calls an open card makes gets another input: add a new action instead.

**Limit:** this works when the hosting keeps Next.js's action key between builds. If a release gets a new key, every
open page needs a reload, as with any release: scores on the everyday and league cards stay on the phone and are sent
then, but unsaved typing on the old Whole card is lost. So release when nobody is in the middle of a round.

# Three fixes built after the December 26, 2026 release version

Found by simulation with made-up players on December 24, 2026. All three were in the app before that release. No database
change. Branch `after-saturday`, on top of `f72d19f`.

## 1. Courses with only 9 holes: course handicap
Everyday rounds halved (rating - par), but a 9-hole course's rating and par are already for nine holes. Now by USGA Rule
6.1b: half the index (to a tenth) x slope / 113 + (rating - par). An 18-hole rating saved on a 9-hole course is halved
first (`as18`, moved from `leagueHandicap.ts`). Nine holes of an 18-hole course are unchanged. Handicaps are locked in
when a round starts, so rounds already started keep theirs.

## 2. Teeing off on 10 for 18 holes
Start a round has a "First hole" choice, 1 or 10 (18 holes on an 18-hole tee only). `roundHoles` gives the holes in the
order played, so the card, whole card, clock, games and carries all follow it. In a Nassau off 10 the back nine is the
first bet and is named Back. The club weekly game reads the round's start hole for a player who left early.

## 3. Reads that stopped at 1000 scores
Supabase returns at most 1000 rows a request, with no error. That is 55 full cards.
- Events with 56 or more players: the live leaderboard, skins, the commissioner's score sheet, shortening a round, a
  Ryder Cup with 14 or more tee times, and **closing a match-play play-in, which could send the wrong players through**.
- One player with 56 or more finished rounds: league handicap, stats, trophies and My rounds.
- A club weekly game with 56 or more players.
These now read every row (`allRows`), or ask for at most 50 cards at a time (`chunks`).

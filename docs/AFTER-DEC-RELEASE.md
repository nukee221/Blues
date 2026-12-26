# Fixes built after the December 26, 2026 release version

Found by simulation with made-up players on December 24 (1 to 3) and December 25 (4 to 10), 2026. All were in the app before
that release. No database change. Branch `after-saturday`, on top of `f72d19f`.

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

## 4. Nassau after a shotgun start
A tour Nassau counted from hole 1 whatever hole the group teed off on, so a group off 10 saw nothing until hole 1, and
presses started by hole number. `nassauMatch` takes the group's start hole and goes in the order played. Front and back are
still holes 1 to 9 and 10 to 18. Skins still carry by hole number, because groups in one skins game start on different holes.

## 5. Quota with fewer than 18 holes
The quota was always 36 minus the handicap. `quotaFor` now gives 2 points for each hole that counts, minus the strokes the
player gets on those holes (the same strokes net scoring uses). 18 holes are unchanged. The card shows the same quota, and
the points on the holes that count.

## 6. Tour events on a course with only 9 holes: half the handicap
`playingHandicap` gave a player their full 18-hole handicap over 9 holes. It is now half: half the index, or by course
handicap USGA Rule 6.1b, as everyday rounds do (section 1). This changes every net tour event on a 9-hole course, not
only matches and quota. Handicaps already locked in for a round keep their value.

## 7. Matches on a course with only 9 holes
`matchStatus` gave strokes by an 18-hole card. It now uses the number of holes on the course, as the card's dots do.

## 8. Season points past 1000 rows
Season standings, Championship places, trophies, the commissioner's points page and teams by season standings now read every
points row (`allRows`). 72 players and 14 events is past the limit.

## 9. Rounding
- League handicap: an average or a round ending in exactly 5 hundredths could come out 0.1 low. It now rounds up.
- Tour playing handicaps and team handicaps: a half rounds up (USGA Rule 6.2a), so a plus 2.5 plays off plus 2, as in
  everyday rounds. It was plus 3. Handicaps of 0 and higher are unchanged.

## 10. Following, in the evening
The next event is picked by today's date in Central time, not UTC, which is tomorrow from 6 or 7 PM.

## 11. Team handicaps rounded once
Scramble and alternate shot rounded each player and then the team, so 1 in 10 scramble teams and 1 in 4 alternate shot teams
were a stroke off. The team is now rounded once, at the end (USGA Rule 6.2a, Appendix C), from the index saved with the card
(`unroundedPlaying`, `lib/teamPlaying.ts`). A locked-in handicap that does not come from that index (typed in, imported) is
used as it is. Team handicaps are worked out when a page opens, so rounds dated before January 1, 2027 keep the old way and
no match already played changes. The everyday scramble game still uses the whole-number handicaps saved with the round.

## 12. Member/guest
- Set flights: as even as possible (10 teams in 4 flights: 3-3-2-2; it was 3-3-3-1, one team with nobody to play).
- A match with no hole played, such as the back nine of a round cut to 9, has no result ("Not played"). It gave each team ½.
- After a shotgun start a match shows from the first hole the card plays. The final result was already right.

## 13. The schedule in the phone's calendar
Events page: "Add the schedule to my calendar". `/calendar/<player id>.<signature>.ics` opens without signing in and lists
this year's and later rounds that have a date: event name, date, course, any change note. Drafts are left out; moved and
cancelled rounds update by themselves. It works only while the player is on the tour roster. The signature uses the
server's service key, so nothing is stored; changing that key ends every link, and players add the schedule again.
No database change. The privacy page says what a calendar app gets.

## 14. Follow a live everyday round by link
**Database update first:** `supabase/migrations/0121_round_links.sql` (one new table, `round_links`: round, link code, when;
changes no existing rows; safe to run twice; before it runs the button is hidden and everything else works as before).
- Round menu: the player who started the round turns it on, on the day of the round. Everyone in the round sees "Others can
  follow this round by link" on their card and can stop it, also after the round is finished.
- `/follow/<code>` opens without signing in: course, date, names, scores, the hole the group is on, so anyone with the link
  can tell where the group is. The phone's GPS, ids, handicaps, stats, games and bets are not sent (`FollowedRound` in `lib/roundFollow.ts` is all of it). It asks again every 30 seconds
  while it is on screen. Search engines are told not to list it.
- It ends at midnight Central after the round's day, when stopped, or when the round is deleted or its owner deletes their
  account. A stopped link never works again; a new one has a new code. Codes more than two days old are deleted the next time anyone
  makes a link.
- A scramble shows its teams. A player who left early shows "Left after hole 12", and the group doesn't wait for them.
- The round menu says all of this before the link is turned on, and the privacy page says it too.
- Undo: `drop table public.round_links;` ends every link and hides the button.

## 15. Everyday course handicap: an exact half goes up
Index 12.7 at rating 71.8, slope 113, par 72 is exactly 12.5. The app gave 12; it now gives 13, like tour handicaps (USGA Rule
6.2a). `casualCourseHandicap` in `lib/casualRound.ts`. No database change.
- **Rounds already started or finished keep their saved strokes.** The new rounding is used when a round is started, a player is
  added, or a player's tee is changed (in a finished round only after it is reopened).
- **Left alone on purpose, each needs its own yes** because it would change results already shown: the league handicap for
  players without GHIN (`adjustedGross` works it out again from old rounds) and the everyday scramble team handicap
  (`lib/games/scramble.ts`, worked out each time a game is opened).

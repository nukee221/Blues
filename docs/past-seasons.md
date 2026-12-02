# Past seasons (2023–2026) — import notes

Source: the commissioner's Squabbit tournament CSV exports (27 events) and his own Hackers Cup score sheets
(PDF: 2023, 2024, 2025). The 2023 Masters was in TheGrint (no export). The raw files hold players' emails and
phone numbers, so they are **not** kept in the repository; they are re-uploaded for the import.

## Events received
| Season | Events |
|---|---|
| 2023 | Open (Jul 15, 2 rounds); Hackers Cup (sheet) |
| 2024 | Face-Off 2-Man Best Ball (Feb 10); Match Madness (match play, Mar 1); Masters (Apr 6–7); 2nd Huntsville Open (Jun 29–30); Face-Off 2-Man Shootout (Jul 27); Season Championship (Sep 7–8, 3 rounds); Fall Match Play (Sep 12); Hackers Cup (sheet) |
| 2025 | Pre-Super Bowl 2-Man Scramble (Feb 1); March Madness Classic (alternate shot, Mar 9); Spring Match Play (Mar 21); Masters* (Apr 5–6); May the 4th Stableford (May 4); 3rd Huntsville Open (Jun 22); 1st Hackers Cup 2-Man Shamble (Jul 27); Fall Match Play (Aug 15); 2-Man Quota (Aug 17); Season Championship (Oct 26–Nov 2, 3 rounds); Hackers Cup (sheet) |
| 2026 | Kick-off Scramble (Feb 8/22); Spring Match Play (Mar 20); Masters (Apr 25–26); Red Tee Tussle (May 31); Huntsville Open (Jul 12); Livin On A Prayer (Aug 2); Hackers Cup Ryder Cup (Sep 13); 2-Man 4-Club Shamble (Nov 8) |

## Rules confirmed by the commissioner (2026-12-02)
- Squabbit match-play events have no pods (they had to be removed to give points); pods are read from who played
  whom, and the first round with byes is the start of the playoffs.
- Masters: everyone plays the same tees (2024 round 1: two Sunset Landing groups have no par/stroke index in the
  export; use the Blue tees' holes).
- An empty match-play card is a forfeit (the W/L column has the winner).

## Import choices (step 6b)
- Individual events: "Squabbit's results as they were" for the 2025 Masters (rain-out), 2026 Huntsville Open (storm),
  2025 Season Championship (Kim's penalty) and 2024 Season Championship (head start); the app's scoring for the rest
  (2024: one-round players got no points — matches the 2024 standings).
- A few lower places in the 2025 Masters and 2025 Open are one place apart from the standings: Squabbit's league skipped
  a player (not a league member); mark that player as a guest in the import.

## Answers (commissioner 2026-12-02)
- 2025 Season Championship: Adam Kim had a 2-stroke penalty for being late to his tee time (+21 → +23 is right).
- 2025 Masters: rained out at Goose Pond Plantation; moved last-minute to Colonial for round 2, so only the players
  who could make it played round 2 (Squabbit placed the others after them).
- 2026 Huntsville Open: a storm closed the course during round 2; scoring stopped where each player was (not DQ),
  and they still got points from where they finished (the leaders were then sent back out).
- 2026 Kick-off Scramble: the better of the two rounds counts.
- 2026 Hackers Cup: the commissioner will pull the real scores (the app was confusing that day).
- Seasons: the Fall Match Play starts late in the season and is not finished by the Season Championship, so it
  counts in the next season (the Squabbit file labels show it: Aug 2025 Fall Match Play → 2026 season,
  Sep 2024 → 2025 season). Everything else counts in the season it is played.
- Hackers Cup sheets: the PDF named "2022" is the 2022 test event, counted in the 2023 season as "22 Hacker Cup"
  (its 8 Blue winners match the sheet's 150s). There is no sheet for the "23 Hacker Cup" column: import it from the
  2023 points sheet (150 winning team, 50 losing team), without cards.

## 2023 points race (commissioner's sheet)
Columns: 22 Hacker Cup, 23 Masters, 23 Open, 23 Hacker Cup (24 Masters/Open empty). Finish points table:
500, 300, 190, 135, 110, 100, 90, 85, 80, 75, 70, 65, 60, 57, 55, 53, 51, 49, 47, 45, 43, 41, 39, 37, 35.5, 34,
32.5, 31, 29.5, 28 (1st–30th), NA 0; ties share the average (T3 = 162.5). Hackers Cup: 150 winning team,
50 losing team. The sheet also gives the 2023 Masters finishing places (TheGrint, no cards), e.g. 1st Josh
Uberroth, 2nd Zach Gruman. Total leader: Josh Uberroth 1000.

## Recomputed with the app's rules: matches Squabbit
Hole values (net to par, gross to par, Stableford points) were recomputed from the gross scores and playing
handicaps on the cards, and team totals from the players' values:
- Stroke play (net, playing handicap = index rounded, 100%): every round of every stroke event.
- 2026 2-Man 4-Club Shamble (best 1 of 2 Stableford points), 2026 Red Tee Tussle (best gross ball),
  2026 Livin On A Prayer (3-man, all three net scores count), 2025 2-Man Quota (both players' points − quota).
- Champions on the poster: 2026 Masters Terry Gaspich −7, 2026 Huntsville Open Jeff Wolstenholme −8.

## Differences and open questions
1. 2024 Season Championship: totals are lower than the three rounds added up by 7, 6, 5, 4, 3, 2, 1, 0 strokes
   (Morgana −7, Hagarty −6, Smith −5, Gruman −4, King −3, Kenny −2, Brittain −1, Johnson 0): looks like a head
   start by seed. **Confirmed (commissioner 2026-12-02):** through 2024 the Season Championship gave the points
   leaders a starting-stroke head start (like the PGA Tour's Tour Championship then); 2025 was the first year
   everyone started even (the PGA Tour dropped it the same year). The import needs per-player starting strokes
   for 2024 (seed 1 −7 … seed 8 E).
2. 2025 Season Championship: Adam Kim's rounds +1, +3, +17 = +21, total shows +23.
3. 2025 Masters*: only 10 players have a round 2; the rest are listed +23…+33 in order (Squabbit placeholders).
4. 2026 Huntsville Open: 8 players without a full round 2 (9, 16, 17 holes or none); Squabbit placeholders +22…+28.
5. One-round players in two-round events: 2023 Open (Jake Renzi), 2024 Masters (Jared Widner), 2024 Open
   (James Penny), 2025 Open (Sean Kenny, round 2 only).
6. 2026 Hackers Cup: Squabbit shows Blue 3 – Red 2 (a point per tee time). **Real result (from the 15 match screens,
   confirmed): Blue 11½ – Red 8½**, 4 points a tee time (groups: Blue 3–1, 2–2, 1–3, 2–2, 3½–½).
7. 2025 Pre-Super Bowl Scramble uses a modified Stableford (birdie 2, par 1, bogey 0, double or worse −2), gross.
8. 2026 Kick-off Scramble: two teams played two rounds and the better round counted (to confirm).
9. Season points actually awarded (per event or final standings) are still needed to check the points math.

## Formats the app needs for the import
2-man scramble and alternate shot (one ball per team) for stroke events; team quota and LIV-style "all scores
count" (sums of the players' existing scores); starting strokes per player (2024 Season Championship).

## Hackers Cups for the "Team cup sheet" import (read from the commissioner's sheets)
Points: winning team 150, losing team 50. Paste each team's players into the sheet form.
- **Hackers Cup (2022 test event, counts in the 2023 season):** Blue 11.5 – Red 4.5.
  Blue: Shannon Hagarty, Walter King, Matt Bowen, Don Bowen, Jake Renzi, Ian Wagner, Zach Gruman, Jared Widner.
  Red: Stephen Bonuchi, Jessie Mitchell, Adam Kim, Will Bowen, Tim Smith, Travis Widner, Sean Kenny, Josh Almond.
- **23 Hacker Cup (2023 season, no sheet; teams from the 2023 points sheet, score unknown: list the winners first).**
  Winners (150): Matt Bowen, Stephen Bonuchi, Walter King, Jake Renzi, Matt Brittain, Timothy Smith, Michael Morgana,
  Josh Almond, Will Bowen, Terry Gaspich. Losers (50): Zach Gruman, Shannon Hagarty, Jared Widner, Ian Wagner,
  Sean Kenny, Travis Widner, Dave Edwards, Jessie Mitchell, Adam Kim, Payton Brown.
- **2024 Hacker's Cup:** Blue 10.5 – Red 9.5.
  Blue: Shannon Hagarty, Adam Kim, Jessie Mitchell, Jake Renzi, Walter King, Wayne O'Bannon, Ryan Johnson, Jeremy Smith,
  Sean Kenny, Matt Brittain. Red: Stephen Bonuchi, Tim Smith, Zach Gruman, Travis Widner, Matt Bowen, Don Bowen,
  Ian Wagner, Dave Edwards, Will Bowen, Josh Almond.
- **2025 Hackers Cup:** Red 12.5 – Blue 11.5.
  Blue: Ryan Johnson, Dave Edwards, Jessie Mitchell, Seth Runion, Richard Ramhold, Mike Morgana, Wayne O'Bannon,
  Terry Gaspich, Sean Kenny, Stephen Bonuchi, Jake Renzi, Josh Almond. Red: Matt Brittain, Jake Blackburn, Walter King,
  Shannon Hagarty, Donald Ramhold, Tim Smith, Zach Gruman, Matthew Cox, Silas Beasinger, Jeff Wolstenholme,
  Travis Widner, Ian Wagner.
- **2026 Hackers Cup Ryder Cup:** import the Squabbit file and enter the real score, Blue 11.5 – Red 8.5.

## Match play (step 6c, checked)
Points follow Squabbit's Matchplay table order (equal totals share the average): 2024 Match Madness, Fall Match Play
(Sep 2024, 2025 season), 2025 Spring, Fall Match Play (Aug 2025, 2026 season) and 2026 Spring all match the standings.

## Import guide (step 6d): the choices that reproduce the standings
Checked on the real files (local only): with these choices every event's points match the commissioner's Squabbit
standings for 2024, 2025 and 2026, and the 2023 season totals match his 2023 points race for every player.
Pick the names in the preview: Robert Renzi = Jake Renzi, Rusty Robinson = Rustyn Robinson, BunnOmatic = James Bunn,
Nate = Nathan Allen, Terry G = Terry Gaspich, D E (PhillyDaaaaave) = Dave Edwards.

| Event | Choices |
|---|---|
| 2023 Open (Squabbit file) | Finishing order: "Places I type in", paste the 2023 Open places below |
| 2023 Masters (no file) | My own sheet, Places only, paste the 2023 Masters places below; type Major |
| Every Season Championship (2024, 2025) | No season points (the Championship only decided the champion) |
| 2025 Masters | Squabbit's results as they were; guest: Russell Johnson |
| 2025 Huntsville Open | Guest: Ricky Smith |
| 2025 March Madness Classic | Guest: Judson Griffin |
| 2026 Masters | Guest: Russell Johnson; Nate is Nathan Allen |
| 2026 Huntsville Open | Squabbit's results as they were; guest: Zack Kamerman |
| 2026 Kick-off Scramble | Team points: Winners share 1st and 2nd |
| 2026 Red Tee Tussle | Team points: Players share the places the team covers |
| 2026 Livin On A Prayer | Team points: Players share the places; Individual points too: 330, 110, 90, 70, 57.2, 51, 45, 35, 30, 25, 20, 15 |
| 2026 2-Man 4-Club Shamble (Nov 8, last event) | Double points; Team points: Winners share 1st and 2nd (Travis Widner played) |
| 2024 and 2025 team events | Team points: Each player gets the team's place points (the default) |
| Hackers Cups | My own sheet, Team cup (lists above); 2026 from its Squabbit file with the score 11.5 / 8.5 |

Individual points on Livin On A Prayer: Squabbit's own second table; only the sums of tied places are known (2nd+3rd =
200, 4th+5th = 127.2, 9th+10th = 55), so any list with those sums gives the same points.

**2023 Open places** (names as in the Squabbit file):
```
1st Josh Uberroth
T2 Stephen Bonuchi
T2 Matt Brittain
T4 Michael Morgana
T4 Matt Bowen
6th Shannon Hagarty
7th Timothy Smith
T8 Zach Gruman
T8 Josh Almond
10th Sean Kenny
11th Dave Edwards
12th Walter King
T13 Rusty Robinson
T13 Jared Widner
15th Benjamin Bond
16th Travis Widner
17th Terry Gaspich
18th Ian Wagner
19th Joshua Faint
20th Jake Renzi
```
**2023 Masters places** (TheGrint, from the 2023 points race):
```
1st Josh Uberroth
2nd Zach Gruman
T3 Matt Bowen
T3 Shannon Hagarty
5th Sean Kenny
6th Timothy Smith
7th Travis Widner
8th Jared Widner
9th Jake Renzi
10th Michael Morgana
T11 Stephen Bonuchi
T11 Walter King
T11 Ian Wagner
14th Will Bowen
15th Thomas Jordan
```

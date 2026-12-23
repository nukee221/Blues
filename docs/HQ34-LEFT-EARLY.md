# HQ #34: Left early (everyday rounds)

A player leaves after hole 12; the others can finish and the pace moves on. No score is erased. Tournament cards are not touched.

- **Database update first:** `supabase/migrations/0120_left_early.sql` (three empty columns on `casual_round_players`; safe to run twice; no existing row changes). Before it runs, the button is hidden and everything else works as before. 0097 to 0119 belong to the unreleased tournament branch: if 0120 goes first, those must later be renumbered or applied with `--include-all`.
- **One rule** (`lib/roundCompletion.ts`): who is still playing, what is missing, late scores, when a hole was finished. Both cards, the server's Finish and the pace use it. A blank never means someone left.
- **Marking** (`actions/roundPlayers.ts`): only the player who started the round. Refused with a score after that hole, on the last hole, with no scores yet, on a finished round, or while the player is in a side game. Every game but a scramble is a whole-group game. Once someone has left, no whole-group game can be set up or changed.
- **Finish** (`actions/rounds.ts`): the server now checks the stored scores and names what is missing. Before, it finished any round when asked. A complete scramble still finishes without player scores, now from the whole card too. Reopening is never blocked.
- **Everyone left:** Finish becomes "End the round here", asked again, closed with no alert and no results.
- **Results:** a marked player's round is not in handicap, stats, trophies, the feed or follower alerts, even if late scores fill the card. Weekly club game: no place money, skins on holes played stay. The round is no longer "in progress" for them.
- **Nudge:** "Sending…", then "Nudge saved…", or "Nudge not sent: check your connection". It never claims the others saw it.
- **Privacy page:** says what is kept (last hole, when, by whom). English and Spanish.

Decided while building:
- The round's last hole can't be the hole someone left on: that is a finished round.
- A score that arrives late, past the hole they left on, is stored and shown to the owner, and left out of the card's totals. "My rounds" and the export still show what is stored, so they include it.
- Marking checks the side games first, then writes. A game started in that same second on another phone would not be seen.

**Rollback:** the old app ignores the columns, but a round with a marked player can't be finished on the old screens.

Tests: `test/roundCompletion.test.ts`, `test/integration/leftEarly.int.test.ts`, `e2e/left-early.spec.ts`, plus `round-clock`, `instant-buttons`, `weeklyGame`, `groupReactions`.

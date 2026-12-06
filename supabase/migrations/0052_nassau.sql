-- 0052_nassau.sql — Nassau side game (Batch 5 step 2).
--
--   * events.nassau_mode: 'off' (default), 'gross', 'net' or 'both' (two separate games).
--   * events.nassau_type: 'match' — each player against every other player in their tee group: front 9, back 9 and
--     overall are each a bet, with automatic presses at 2 down; or 'pool' — the whole field: low front, low back and
--     low 18 each win a third of the pot.
--   * events.nassau_cents: 'match': the amount of each bet; 'pool': the buy-in per player, per game, per round.
--   * registrations.in_nassau: the player is in the Nassau (opt in while sign-up is open; the commissioner can change
--     anyone until the event is final). Written through the server (service role).
-- Results are worked out from the round's scores when shown; nothing else is stored. Money is paid outside the app.

alter table public.events
  add column nassau_mode text not null default 'off' check (nassau_mode in ('off', 'gross', 'net', 'both')),
  add column nassau_type text not null default 'match' check (nassau_type in ('match', 'pool')),
  add column nassau_cents int not null default 0 check (nassau_cents between 0 and 100000);

alter table public.registrations
  add column in_nassau boolean not null default false;

-- Ryder Cup tie (Batch 3 step 5): level on points after every match goes to a chipping playoff on the
-- green (players picked, best chip wins, until one side wins). The commissioner records the winner here;
-- it decides the cup and the winning team's season-points bonus.
alter table public.events
  add column rc_playoff_winner text null check (rc_playoff_winner in ('red', 'blue'));

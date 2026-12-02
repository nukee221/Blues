-- Past-season import (Batch 4 step 6b): team events where every player's score counts on each hole
-- (e.g. a 3-man "LIV" event: all three net scores add up). scores_per_hole may now be up to 4.
alter table public.events drop constraint events_scores_per_hole_check;
alter table public.events add constraint events_scores_per_hole_check check (scores_per_hole between 1 and 4);

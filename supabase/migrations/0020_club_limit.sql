-- 4-club and other club-limit events (Batch 2 step 7): an honor rule shown to players on the event
-- page, tee sheet, tee-sheet email and scorecard. Null = no limit. Not used in scoring.
alter table public.events
  add column club_limit int null check (club_limit between 1 and 13);

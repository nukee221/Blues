-- Quota scoring (Batch 2 step 3): points from gross scores against each player's quota
-- (36 − playing handicap). Uses the same per-event points table column as Stableford.
alter table public.events drop constraint events_scoring_check;
alter table public.events add constraint events_scoring_check check (scoring in ('strokes', 'stableford', 'quota'));

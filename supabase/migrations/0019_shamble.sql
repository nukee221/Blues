-- Shamble (Batch 2 step 6): a team format scored by Stableford. On each hole every player's
-- Stableford points (events.stableford_points, net or gross by handicap mode and allowance %) are
-- worked out and the best `scores_per_hole` of each team count; most points wins. Season points
-- use events.team_points like best ball.
alter table public.events drop constraint events_scoring_check;
alter table public.events add constraint events_scoring_check check (scoring in ('strokes', 'stableford', 'quota', 'best_ball', 'shamble'));

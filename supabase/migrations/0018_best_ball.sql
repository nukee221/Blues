-- Best ball (Batch 2 step 5): a team format on the event's saved teams. On each hole the best
-- `scores_per_hole` scores (1 or 2, net or gross by the event's handicap mode) of a team count.
-- `team_points` is how team finishes become season points: 'average' (each player gets the
-- average of the places the team covers) or 'full' (each player gets the team place's points).
alter table public.events drop constraint events_scoring_check;
alter table public.events add constraint events_scoring_check check (scoring in ('strokes', 'stableford', 'quota', 'best_ball'));
alter table public.events
  add column scores_per_hole int not null default 1 check (scores_per_hole in (1, 2)),
  add column team_points text not null default 'average' check (team_points in ('average', 'full'));

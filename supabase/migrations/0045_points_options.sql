-- 0045_points_options.sql — Batch 4 step 6d: points options the commissioner chooses per event.
--
--   * events.points_multiplier: 2 = double points (the last event of the year); 1 = normal.
--   * events.individual_points: team events only, LIV style: each player also gets points for their own place
--     (stroke play over the cards), from this table (1st, 2nd, …; ties share). Null = team points only.
--   * events.team_points 'winners_share': the winning team's players share 1st and 2nd place points; every other team
--     gets its team place's full points (as Squabbit gave them in 2026).
--   * events.no_points: the event gives no season points (a past Season Championship decided the champion only).

alter table public.events
  add column points_multiplier numeric(3,1) not null default 1 check (points_multiplier > 0 and points_multiplier <= 5),
  add column individual_points numeric[] null check (individual_points is null or cardinality(individual_points) between 1 and 200),
  add column no_points boolean not null default false;

alter table public.events drop constraint events_team_points_check;
alter table public.events add constraint events_team_points_check check (team_points in ('average', 'full', 'winners_share'));

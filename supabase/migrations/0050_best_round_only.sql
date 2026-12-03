-- 0050_best_round_only.sql — "only the best round counts" for a multi-round event (e.g. the Season Kick-off:
-- the better of round 1 and round 2). The event leaderboard and the season points use each player's (or team's)
-- best finished round, compared to par; anyone with one finished round is placed. Off by default.
alter table public.events
  add column best_round_only boolean not null default false;

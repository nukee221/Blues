-- Scramble in everyday rounds (Batch 7 step 4). Each team plays one ball, so the game keeps its own score sheet: one
-- score per team per hole, and whose drive was used. settings: teams (any size; people from the round or typed in),
-- handicap (gross, or a percent of each player's handicap), percents, minDrives (0 = not tracked), format
-- (total or match). One team plays against par. stake_cents: each player on a losing team pays it, split among the
-- winners. Server actions only (service role).
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau', 'best_ball', 'scramble'));

create table public.casual_game_scores (
  game_id    uuid not null references public.casual_round_games (id) on delete cascade,
  team       int not null check (team between 0 and 19),
  hole       int not null check (hole between 1 and 18),
  score      int not null check (score between 1 and 20),
  drive      text check (drive is null or char_length(drive) <= 80),
  updated_at timestamptz not null default now(),
  primary key (game_id, team, hole)
);
alter table public.casual_game_scores enable row level security;
revoke all on public.casual_game_scores from public, anon, authenticated;
grant all on public.casual_game_scores to service_role;

-- Best ball in everyday rounds (Batch 7 step 4). settings: teams (round player -> A/B, picked or random), balls (1 or
-- 2 counting a hole), format (match/total), counts (net/gross), strokes. stake_cents: each loser pays it, split
-- among the winners; 0 means points only.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau', 'best_ball'));

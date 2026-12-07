-- Vegas in everyday rounds (Batch 7 step 4). Four players, two teams of two. settings: teams (A/B by round player),
-- switch ('none' | 'six': partners change every 6 holes), flip ('none' | 'birdie' | 'eagle': the other team's number
-- is turned high digit first), big ('high_first' | 'cap9' | 'double_par': scores of 10 or more), counts (net/gross),
-- strokes. stake_cents is a point; 0 means points only.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau', 'best_ball', 'scramble', 'wolf', 'vegas'));

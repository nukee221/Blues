-- Shamble in everyday rounds (Batch 7 step 4). Everyone tees off, the team picks one drive, then each player plays
-- their own ball in. settings: mode ('two' teams | 'one' team against the course), teams (A/B by round player), scoring
-- ('stableford' | 'stroke' | 'match'), balls (1 or 2 scores count a hole), points (Stableford table), counts
-- (net/gross), percent (share of each player's strokes for net), strokes, drives ('off' | 'track' | 'min'), minDrives,
-- fourClub (honor-rule note), money ('player' | 'point'), driveUsed (by "team:hole"). stake_cents 0 = points only.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau', 'best_ball', 'scramble', 'wolf', 'vegas', 'shamble'));

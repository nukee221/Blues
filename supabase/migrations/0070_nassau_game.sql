-- Nassau in everyday rounds (Batch 7 step 4). settings: format (match/stroke), counts (net/gross), presses (on/off),
-- strokes. stake_cents is each bet (front, back, total, each press); 0 means points only.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau'));

-- Skins in everyday rounds (Batch 7 step 4). settings: counts (net/gross), carryover (ties carry or are lost),
-- money (per_skin: stake_cents a skin from each other player; pot: stake_cents is each player's buy-in), strokes.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins'));

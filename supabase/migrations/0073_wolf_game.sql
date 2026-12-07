-- Wolf in everyday rounds (Batch 7 step 4). settings: order (tee order of round players), blind (blind wolf allowed,
-- ×3), lastPlaceWolf (last place is the wolf on the last two holes), counts (net/gross), strokes, picks (the wolf's
-- choice by hole: a partner, lone or blind). stake_cents is a point; 0 means points only. Rounds can now have 5.
alter table public.casual_round_games drop constraint casual_round_games_kind_check;
alter table public.casual_round_games add constraint casual_round_games_kind_check check (kind in ('stableford', 'skins', 'nassau', 'best_ball', 'scramble', 'wolf'));

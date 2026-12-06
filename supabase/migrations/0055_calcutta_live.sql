-- 0055_calcutta_live.sql — Calcutta live bidding in the app (Batch 5 step 3c).
--
--   * calcutta_mode 'auction': the commissioner puts one player up at a time; players bid on their phones
--     (calcutta_bids, with the minimum bid and raise from 0054); the commissioner taps Sold (the high bid becomes the
--     sale in calcutta_lots) or Pass.
--   * events.calcutta_up_player_id: the player up for auction now (null between players).
--   * events.calcutta_up_since: when they were put up; only bids since then count (a player can go up again).

alter table public.events
  add column calcutta_up_player_id uuid null references public.players(id) on delete set null,
  add column calcutta_up_since timestamptz null;

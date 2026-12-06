-- 0054_calcutta_silent.sql — Calcutta silent bids in the app (Batch 5 step 3b).
--
--   * events.calcutta_bid_deadline: bidding is open until then (calcutta_mode 'silent').
--   * events.calcutta_min_bid_cents / calcutta_raise_cents: the first bid on a player must be at least the minimum;
--     each later bid must beat the high bid by at least the raise.
--   * events.calcutta_closed_at: set when bidding closes (the deadline passes, or the commissioner closes it early);
--     the high bids are then written to calcutta_lots as the sales. A new future deadline reopens bidding.
--   * calcutta_bids: every bid (who, on which player, how much). Equal bids on a player are refused.
-- Read and written through the server only (service role): no policies.

alter table public.events
  add column calcutta_bid_deadline timestamptz null,
  add column calcutta_min_bid_cents int not null default 0 check (calcutta_min_bid_cents between 0 and 10000000),
  add column calcutta_raise_cents int not null default 500 check (calcutta_raise_cents between 100 and 1000000),
  add column calcutta_closed_at timestamptz null;

create table public.calcutta_bids (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  bidder_id uuid not null references public.players(id) on delete cascade,
  amount_cents int not null check (amount_cents between 100 and 10000000),
  created_at timestamptz not null default now(),
  unique (event_id, player_id, amount_cents)
);
create index calcutta_bids_event_idx on public.calcutta_bids (event_id, player_id, amount_cents desc);

alter table public.calcutta_bids enable row level security;

-- 0053_calcutta.sql — Calcutta pool (Batch 5 step 3).
--
--   * events.calcutta_mode: 'off' (default); 'live' — the commissioner runs the auction in person and types each
--     winning bid; 'silent' and 'auction' (bids in the app) are reserved for the next steps.
--   * events.calcutta_places: % of the purse for 1st, 2nd, 3rd… (adds up to 100). Ties split the places they share.
--   * events.calcutta_cuts: taken off the top first, e.g. [{"name":"Club","pct":10}].
--   * calcutta_lots: who bought each player and for how much; half_back = the buyer sold half back to the player
--     (the player pays half the price and gets half the winnings).
-- Read and written through the server only (service role): no policies. Money is paid outside the app.

alter table public.events
  add column calcutta_mode text not null default 'off' check (calcutta_mode in ('off', 'live', 'silent', 'auction')),
  add column calcutta_places jsonb not null default '[50, 30, 20]'::jsonb,
  add column calcutta_cuts jsonb not null default '[]'::jsonb;

create table public.calcutta_lots (
  event_id uuid not null references public.events(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  buyer_player_id uuid null references public.players(id) on delete set null,
  buyer_name text null check (buyer_name is null or char_length(buyer_name) between 1 and 60),
  price_cents int not null check (price_cents between 0 and 10000000),
  half_back boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (event_id, player_id),
  check (buyer_player_id is not null or buyer_name is not null)
);

alter table public.calcutta_lots enable row level security;

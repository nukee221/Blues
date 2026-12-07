-- Games in everyday rounds (Batch 7 step 4). One row per game the group plays in a round; Stableford first, the
-- others (skins, Nassau, best ball, scramble, wolf, Vegas, Shamble) add their kind here as they are built.
-- settings holds the game's choices (for Stableford: the points table, net or gross, strokes per player).
-- stake_cents is the money per point, skin or match; 0 means points only. Server actions only (service role).
create table public.casual_round_games (
  id          uuid primary key default gen_random_uuid(),
  round_id    uuid not null references public.casual_rounds (id) on delete cascade,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.players (id) on delete set null,
  kind        text not null check (kind in ('stableford')),
  settings    jsonb not null default '{}'::jsonb,
  stake_cents int not null default 0 check (stake_cents between 0 and 100000),
  unique (round_id, kind)
);

alter table public.casual_round_games enable row level security;
revoke all on public.casual_round_games from public, anon, authenticated;
grant all on public.casual_round_games to service_role;

-- Everyday rounds (Batch 6 step 3): a round outside tour events, on any tour course, alone or with friends.
-- Read and written only by server actions (service role) after checking the signed-in player is in the round,
-- so RLS is on with no policies. Later steps use these for the league handicap and stats.
create table public.casual_rounds (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid not null references public.players (id) on delete cascade,
  tee_id      uuid not null references public.tees (id),
  play_date   date not null,
  holes       int not null default 18 check (holes in (9, 18)),
  start_hole  int not null default 1 check (start_hole in (1, 10)),
  finished_at timestamptz
);
create index casual_rounds_created_by_idx on public.casual_rounds (created_by);

-- A tour player (player_id) or a guest typed by name; course handicap locked in when the round starts.
create table public.casual_round_players (
  id              uuid primary key default gen_random_uuid(),
  round_id        uuid not null references public.casual_rounds (id) on delete cascade,
  player_id       uuid references public.players (id) on delete cascade,
  guest_name      text check (guest_name is null or length(btrim(guest_name)) between 1 and 60),
  position        int not null,
  course_handicap int,
  check ((player_id is null) <> (guest_name is null)),
  unique (round_id, player_id)
);
create index casual_round_players_player_idx on public.casual_round_players (player_id);

create table public.casual_scores (
  round_player_id uuid not null references public.casual_round_players (id) on delete cascade,
  hole            int not null check (hole between 1 and 18),
  gross           int not null check (gross between 1 and 20),
  created_at      timestamptz not null default now(),
  client_ts       timestamptz,
  primary key (round_player_id, hole)
);

alter table public.casual_rounds enable row level security;
alter table public.casual_round_players enable row level security;
alter table public.casual_scores enable row level security;

-- Spectator accounts (Batch 4 step 4b): people who are not on the roster sign up with a name and email
-- to watch (the public Watch pages) and keep their followed players on any phone. They cannot play,
-- score or see player-only pages. Written and read through the server (service role) only.
create table public.spectators (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid null unique references auth.users (id) on delete set null,
  email      extensions.citext not null unique,
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create table public.spectator_follows (
  spectator_id uuid not null references public.spectators (id) on delete cascade,
  player_id    uuid not null references public.players (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (spectator_id, player_id)
);
alter table public.spectators enable row level security;
alter table public.spectator_follows enable row level security;
revoke all on public.spectators, public.spectator_follows from public, anon, authenticated;
grant all on public.spectators, public.spectator_follows to service_role;

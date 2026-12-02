-- Closest-to-the-pin side game (Batch 4 step 2). The commissioner picks the holes per round; on those
-- holes the scorer enters the group's closest tee shot on the green (player + distance in inches).
-- The round's winner per hole is the shortest distance over every group. Money is paid outside the app.
-- Marks are written and read through the server (service role) only.
alter table public.rounds
  add column ctp_holes smallint[] not null default '{}';

create table public.ctp_marks (
  group_id   uuid not null references public.groups (id) on delete cascade,
  hole       smallint not null check (hole between 1 and 18),
  player_id  uuid not null references public.players (id) on delete cascade,
  inches     integer not null check (inches between 1 and 1800),
  updated_at timestamptz not null default now(),
  primary key (group_id, hole)
);
alter table public.ctp_marks enable row level security;
revoke all on public.ctp_marks from public, anon, authenticated;
grant all on public.ctp_marks to service_role;

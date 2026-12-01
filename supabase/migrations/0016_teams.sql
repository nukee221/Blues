-- Teams for an event (Batch 2 step 4): commissioner-made teams of 2 or 4 for best ball, shamble
-- and other team formats. Players read the teams of visible (non-draft) events; only commissioner
-- server actions (service role) write them.
alter table public.events
  add column team_size int null check (team_size in (2, 3, 4));

create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  event_id    uuid not null references public.events (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  sort_order  int not null default 0
);
create index teams_event_id_idx on public.teams (event_id);

create table public.team_members (
  team_id    uuid not null references public.teams (id) on delete cascade,
  event_id   uuid not null references public.events (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  primary key (team_id, player_id),
  -- a player is on at most one team per event
  unique (event_id, player_id)
);
create index team_members_player_id_idx on public.team_members (player_id);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
revoke all on public.teams, public.team_members from public, anon, authenticated;
grant select on public.teams, public.team_members to authenticated;
grant all on public.teams, public.team_members to service_role;

create policy teams_select on public.teams
  for select to authenticated using (public.event_visible(event_id));
create policy team_members_select on public.team_members
  for select to authenticated using (public.event_visible(event_id));

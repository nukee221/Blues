-- World Cup pods (Batch 2 step 9): a match-play event can start with round-robin pods instead of
-- the stroke play-in; the top finishers then go to a knockout bracket (9b). Everything is set per
-- event by the commissioner. Players read pods of visible (non-draft) events; only commissioner
-- server actions (service role) write them.
alter table public.events
  add column bracket_type text not null default 'single' check (bracket_type in ('single', 'pods')),
  add column pod_advance int null check (pod_advance between 2 and 64);

create table public.pods (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  event_id    uuid not null references public.events (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  sort_order  int not null default 0
);
create index pods_event_id_idx on public.pods (event_id);

create table public.pod_members (
  pod_id     uuid not null references public.pods (id) on delete cascade,
  event_id   uuid not null references public.events (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  -- Commissioner's order inside a tie the head to head does not split (1 = first); null = none.
  tie_order  int null check (tie_order between 1 and 64),
  primary key (pod_id, player_id),
  unique (event_id, player_id)
);
create index pod_members_player_id_idx on public.pod_members (player_id);

create table public.pod_matches (
  id          uuid primary key default gen_random_uuid(),
  pod_id      uuid not null references public.pods (id) on delete cascade,
  event_id    uuid not null references public.events (id) on delete cascade,
  player_a    uuid not null references public.players (id) on delete cascade,
  player_b    uuid not null references public.players (id) on delete cascade,
  -- Winner's player id, or null with halved = true; both null/false = not played yet.
  winner      uuid null references public.players (id) on delete set null,
  halved      boolean not null default false,
  score       text null check (char_length(score) <= 20),
  group_id    uuid null references public.groups (id) on delete set null,
  check (player_a <> player_b),
  check (not (halved and winner is not null))
);
create index pod_matches_pod_id_idx on public.pod_matches (pod_id);
create index pod_matches_event_id_idx on public.pod_matches (event_id);

alter table public.pods enable row level security;
alter table public.pod_members enable row level security;
alter table public.pod_matches enable row level security;
revoke all on public.pods, public.pod_members, public.pod_matches from public, anon, authenticated;
grant select on public.pods, public.pod_members, public.pod_matches to authenticated;
grant all on public.pods, public.pod_members, public.pod_matches to service_role;

create policy pods_select on public.pods for select to authenticated using (public.event_visible(event_id));
create policy pod_members_select on public.pod_members for select to authenticated using (public.event_visible(event_id));
create policy pod_matches_select on public.pod_matches for select to authenticated using (public.event_visible(event_id));

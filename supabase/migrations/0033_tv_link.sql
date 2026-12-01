-- TV leaderboard (Batch 3 step 8): a private link per event for a TV at the club (no sign-in). The token is
-- the key; the commissioner makes a new one to stop an old link. Its own table so that no signed-in player
-- can read it (events are readable column by column); only server code (service role) uses it.
create table public.tv_links (
  event_id    uuid primary key references public.events (id) on delete cascade,
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{20,64}$'),
  created_at  timestamptz not null default now()
);
alter table public.tv_links enable row level security;
revoke all on public.tv_links from public, anon, authenticated;
grant all on public.tv_links to service_role;

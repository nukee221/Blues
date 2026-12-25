-- Follow a live everyday round by link (Stephen, 2026-12-25). Off for every round: a row is a link that is switched on.
-- Only the player who started the round makes one; anyone in the round can delete it. The app stops honoring it the day
-- after the round and removes old rows. Its own table, like tv_links, so no signed-in player can read a link's code:
-- only server code (service role) uses it. Changes no existing rows. Safe to run more than once.
create table if not exists public.round_links (
  round_id    uuid primary key references public.casual_rounds (id) on delete cascade,
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{20,64}$'),
  created_at  timestamptz not null default now()
);
alter table public.round_links enable row level security;
revoke all on public.round_links from public, anon, authenticated;
grant all on public.round_links to service_role;

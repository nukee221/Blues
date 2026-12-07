-- Trophy room (Batch 7 step 5): the app asks before posting a new record, hole-in-one or eagle to the feed. One row per
-- moment the player answered: shared (shows on that round in the feed) or not (don't ask again). round_key is
-- "tour:<groupId>" or "everyday:<roundId>"; moment is e.g. "low18", "ace7". Server actions only (service role).
create table public.trophy_shares (
  player_id   uuid not null references public.players (id) on delete cascade,
  round_key   text not null check (char_length(round_key) <= 80),
  moment      text not null check (char_length(moment) <= 40),
  title       text not null check (char_length(title) <= 80),
  detail      text not null check (char_length(detail) <= 200),
  shared      boolean not null,
  created_at  timestamptz not null default now(),
  primary key (player_id, round_key, moment)
);
alter table public.trophy_shares enable row level security;
revoke all on public.trophy_shares from public, anon, authenticated;
grant all on public.trophy_shares to service_role;

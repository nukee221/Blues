-- Friends' feed (Batch 7 step 2): likes and comments on a player's finished round. An item is
-- "<playerId>|tour:<groupId>" or "<playerId>|everyday:<roundId>" (checked by the server actions). Read and written
-- only by server actions (service role), so RLS is on with no policies.
create table public.feed_likes (
  item        text not null check (char_length(item) <= 120),
  player_id   uuid not null references public.players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (item, player_id)
);

create table public.feed_comments (
  id          uuid primary key default gen_random_uuid(),
  item        text not null check (char_length(item) <= 120),
  player_id   uuid not null references public.players (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index feed_comments_item_idx on public.feed_comments (item, created_at);
create index feed_comments_player_idx on public.feed_comments (player_id, created_at);

alter table public.feed_likes enable row level security;
alter table public.feed_comments enable row level security;
revoke all on public.feed_likes, public.feed_comments from public, anon, authenticated;
grant all on public.feed_likes, public.feed_comments to service_role;

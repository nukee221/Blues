-- League chat (Batch 3 step 6): one tour-wide chat. Players post; the app posts its own news (author null:
-- registrations, tee sheets out, final results). A post is deleted by its author or a commissioner (kept as
-- deleted_at for the record). Emoji reactions from a fixed set. chat_reads holds when each player last
-- opened the chat (the unread dot). Signed-in players read everything not deleted; writes go through the
-- app's server actions (service role).
create table public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  author_id   uuid null references public.players (id) on delete set null,
  kind        text not null default 'user' check (kind in ('user', 'auto')),
  body        text not null check (char_length(body) between 1 and 1000),
  event_id    uuid null references public.events (id) on delete set null,
  deleted_at  timestamptz null,
  deleted_by  uuid null references public.players (id) on delete set null
);
create index chat_messages_created_idx on public.chat_messages (created_at desc);

create table public.chat_reactions (
  message_id  uuid not null references public.chat_messages (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  emoji       text not null check (emoji in ('👏', '⛳', '🔥', '😂', '👍')),
  created_at  timestamptz not null default now(),
  primary key (message_id, player_id, emoji)
);

create table public.chat_reads (
  player_id     uuid primary key references public.players (id) on delete cascade,
  last_read_at  timestamptz not null default now()
);

alter table public.chat_messages enable row level security;
alter table public.chat_reactions enable row level security;
alter table public.chat_reads enable row level security;
revoke all on public.chat_messages, public.chat_reactions, public.chat_reads from public, anon, authenticated;
grant select on public.chat_messages, public.chat_reactions to authenticated;
grant all on public.chat_messages, public.chat_reactions, public.chat_reads to service_role;
create policy chat_messages_select on public.chat_messages for select to authenticated using (deleted_at is null);
create policy chat_reactions_select on public.chat_reactions for select to authenticated using (true);

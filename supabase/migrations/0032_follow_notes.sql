-- Private chat notes about followed players (Batch 3 step 7c): a chat message can be for one player only
-- (for_player_id): "★ Hunter Lane finished round 1: 38 (+2)". Only that player reads it. dedupe_key stops
-- the same note twice (a card signed again after a reopen, an eagle edited and saved again).
alter table public.chat_messages
  add column for_player_id uuid null references public.players (id) on delete cascade,
  add column dedupe_key text null unique;
alter table public.chat_messages drop constraint chat_messages_kind_check;
alter table public.chat_messages add constraint chat_messages_kind_check check (kind in ('user', 'auto', 'follow'));
create index chat_messages_for_player_idx on public.chat_messages (for_player_id) where for_player_id is not null;

drop policy chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages for select to authenticated
  using (deleted_at is null and (for_player_id is null or for_player_id = public.current_player_id()));

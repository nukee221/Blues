-- Open sign-up (Batch 7 step 1a): anyone can make an account for everyday rounds, stats and the League handicap.
-- A self sign-up is a players row with on_tour = false: kept out of tour lists, event sign-up and the tour chat
-- until a club (the tour) adds them (step 1b). Everyone already on the roster stays on the tour.
alter table public.players add column on_tour boolean not null default true;
grant select (on_tour) on public.players to authenticated;
create index players_on_tour_idx on public.players (on_tour) where not on_tour;

create or replace function public.is_tour_player()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select p.on_tour from public.players p where p.user_id = auth.uid()), false)
$$;
revoke all on function public.is_tour_player() from public, anon;
grant execute on function public.is_tour_player() to authenticated, service_role;

-- The player directory lists the tour roster only.
create or replace view public.public_players
with (security_invoker = false)
as
  select id, name, handicap_index, handicap_source, is_commissioner, home_club, photo_version
  from public.players
  where on_tour;

-- Event sign-up: tour players only.
drop policy registrations_insert_own on public.registrations;
create policy registrations_insert_own on public.registrations
  for insert to authenticated
  with check (player_id = public.current_player_id() and public.is_tour_player() and public.registration_open(event_id) and public.self_signup_event(event_id));
drop policy registrations_update_own on public.registrations;
create policy registrations_update_own on public.registrations
  for update to authenticated
  using (player_id = public.current_player_id() and public.is_tour_player() and public.registration_open(event_id) and public.self_signup_event(event_id))
  with check (player_id = public.current_player_id() and public.is_tour_player() and public.registration_open(event_id) and public.self_signup_event(event_id));

-- Tour chat: tour players only (spectator accounts and self sign-ups never read it).
drop policy chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages for select to authenticated
  using (public.is_tour_player() and deleted_at is null and (for_player_id is null or for_player_id = public.current_player_id()));
drop policy chat_reactions_select on public.chat_reactions;
create policy chat_reactions_select on public.chat_reactions for select to authenticated using (public.is_tour_player());

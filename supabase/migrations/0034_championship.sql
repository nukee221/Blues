-- Season Championship (Batch 4 step 1). Only the top 8 in season points (ties at 8th included) sign
-- themselves up; the commissioner can add anyone. The qualifying check needs the whole season's
-- points, so self sign-up and withdrawal for a championship go through the server (service role):
-- players' own registration writes no longer cover championship events.
-- A tie for 1st after 54 holes goes to a playoff; the commissioner records the winner.
alter table public.events
  add column playoff_winner_id uuid null references public.players (id) on delete set null;

create or replace function public.self_signup_event(eid uuid)
  returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.events e where e.id = eid and e.event_type <> 'championship')
$$;
revoke all on function public.self_signup_event(uuid) from public, anon;
grant execute on function public.self_signup_event(uuid) to authenticated;

drop policy registrations_insert_own on public.registrations;
create policy registrations_insert_own on public.registrations
  for insert to authenticated
  with check (player_id = public.current_player_id() and public.registration_open(event_id) and public.self_signup_event(event_id));

drop policy registrations_update_own on public.registrations;
create policy registrations_update_own on public.registrations
  for update to authenticated
  using (player_id = public.current_player_id() and public.registration_open(event_id) and public.self_signup_event(event_id))
  with check (player_id = public.current_player_id() and public.registration_open(event_id) and public.self_signup_event(event_id));

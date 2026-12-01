-- Partner picks (Batch 2 step 4b): for a team event the commissioner can let each registered player
-- choose a partner. Drawing teams with "Players' picks" keeps each pair together.
alter table public.events add column partner_choice boolean not null default false;

create table public.partner_requests (
  event_id    uuid not null references public.events (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  partner_id  uuid not null references public.players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (event_id, player_id),
  check (player_id <> partner_id)
);

alter table public.partner_requests enable row level security;
revoke all on public.partner_requests from public, anon, authenticated;
grant select, insert, update, delete on public.partner_requests to authenticated;
grant all on public.partner_requests to service_role;

-- A player sees and changes only their own pick, and only while registration is open, the event
-- allows picks, and both players are registered.
create or replace function public.partner_pick_allowed(p_event_id uuid, p_player_id uuid, p_partner_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.registration_open(p_event_id)
    and exists (select 1 from public.events e where e.id = p_event_id and e.partner_choice)
    and exists (select 1 from public.registrations r where r.event_id = p_event_id and r.player_id = p_player_id and r.status = 'registered')
    and exists (select 1 from public.registrations r where r.event_id = p_event_id and r.player_id = p_partner_id and r.status = 'registered')
$$;
revoke all on function public.partner_pick_allowed(uuid, uuid, uuid) from public, anon;
grant execute on function public.partner_pick_allowed(uuid, uuid, uuid) to authenticated, service_role;

create policy partner_requests_select_own on public.partner_requests
  for select to authenticated using (player_id = public.current_player_id());
create policy partner_requests_insert_own on public.partner_requests
  for insert to authenticated
  with check (player_id = public.current_player_id() and public.partner_pick_allowed(event_id, player_id, partner_id));
create policy partner_requests_update_own on public.partner_requests
  for update to authenticated
  using (player_id = public.current_player_id() and public.registration_open(event_id))
  with check (player_id = public.current_player_id() and public.partner_pick_allowed(event_id, player_id, partner_id));
create policy partner_requests_delete_own on public.partner_requests
  for delete to authenticated
  using (player_id = public.current_player_id() and public.registration_open(event_id));

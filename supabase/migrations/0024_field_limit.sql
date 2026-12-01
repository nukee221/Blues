-- Field limit with waitlist (Batch 2 step 11). events.field_limit (null = no limit). A player signing
-- up for a full event goes on the waitlist ('waitlist'), in the order they joined. While registration
-- is open (the event is published), a registered player dropping out moves the first waitlisted
-- player up, and so does raising the limit. After registration closes only the commissioner moves
-- players (service role, which may also go over the limit). Both rules live in triggers so every
-- write path follows them, and the event row is locked so two players cannot take the last spot.
alter table public.events
  add column field_limit int null check (field_limit between 1 and 500);

alter table public.registrations drop constraint registrations_status_check;
alter table public.registrations add constraint registrations_status_check check (status in ('registered', 'waitlist', 'withdrawn'));
alter table public.registrations
  add column status_changed_at timestamptz not null default now(),
  -- Set when the waitlist moved the player up; promotion_emailed once the app has told them.
  add column promoted_at timestamptz null,
  add column promotion_emailed boolean not null default false;
create index registrations_event_status_idx on public.registrations (event_id, status, status_changed_at);

-- Full event: a player's own sign-up becomes a waitlist place.
create or replace function public.registrations_capacity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  lim int;
  taken int;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  new.status_changed_at := now();
  -- Only a signed-in player's own write is held to the limit (service role and direct SQL may go over).
  if new.status <> 'registered' or coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;
  select e.field_limit into lim from public.events e where e.id = new.event_id for update;
  if lim is null then
    return new;
  end if;
  select count(*) into taken from public.registrations r
    where r.event_id = new.event_id and r.status = 'registered' and r.id is distinct from new.id;
  if taken >= lim then
    new.status := 'waitlist';
  end if;
  return new;
end;
$$;
revoke all on function public.registrations_capacity() from public, anon, authenticated;

create trigger registrations_capacity
  before insert or update of status on public.registrations
  for each row execute function public.registrations_capacity();

-- Move waitlisted players up while there is room and registration is open (published).
create or replace function public.promote_waitlist(p_event_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  lim int;
  st text;
  taken int;
  nxt uuid;
begin
  select e.field_limit, e.status into lim, st from public.events e where e.id = p_event_id for update;
  if st is distinct from 'published' then
    return;
  end if;
  loop
    select count(*) into taken from public.registrations r where r.event_id = p_event_id and r.status = 'registered';
    exit when lim is not null and taken >= lim;
    select r.id into nxt from public.registrations r
      where r.event_id = p_event_id and r.status = 'waitlist'
      order by r.status_changed_at, r.id limit 1;
    exit when nxt is null;
    update public.registrations set status = 'registered', promoted_at = now(), promotion_emailed = false where id = nxt;
  end loop;
end;
$$;
revoke all on function public.promote_waitlist(uuid) from public, anon, authenticated;
grant execute on function public.promote_waitlist(uuid) to service_role;

create or replace function public.registrations_promote()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.status = 'registered' and new.status <> 'registered' then
    perform public.promote_waitlist(new.event_id);
  end if;
  return null;
end;
$$;
revoke all on function public.registrations_promote() from public, anon, authenticated;

create trigger registrations_promote
  after update of status on public.registrations
  for each row execute function public.registrations_promote();

-- Raising (or removing) the limit while registration is open moves players up too.
create or replace function public.events_limit_promote()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and (new.field_limit is null or new.field_limit > coalesce(old.field_limit, 0) or old.status is distinct from 'published') then
    perform public.promote_waitlist(new.id);
  end if;
  return null;
end;
$$;
revoke all on function public.events_limit_promote() from public, anon, authenticated;

create trigger events_limit_promote
  after update of field_limit, status on public.events
  for each row execute function public.events_limit_promote();

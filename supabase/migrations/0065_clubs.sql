-- Clubs and rosters (Batch 7 step 1b). Anyone can ask to start a club; a tour commissioner approves it. Each club
-- has its own admins. A club invites a player and the player accepts, or a player asks to join and a club admin
-- approves. A player can be on several clubs' rosters. Club admins see a member's League handicap and the rounds
-- behind it. The tour itself is the first club: being an active member of it is what players.on_tour means.
-- Read and written only by server actions (service role), so RLS is on with no policies.
create table public.clubs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        extensions.citext not null unique check (char_length(btrim(name::text)) between 2 and 60),
  status      text not null default 'pending' check (status in ('pending', 'active', 'declined')),
  is_tour     boolean not null default false,
  created_by  uuid references public.players (id) on delete set null
);
create unique index clubs_one_tour on public.clubs (is_tour) where is_tour;

create table public.club_members (
  club_id     uuid not null references public.clubs (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  status      text not null check (status in ('invited', 'requested', 'active')),
  role        text not null default 'member' check (role in ('admin', 'member')),
  primary key (club_id, player_id)
);
create index club_members_player_idx on public.club_members (player_id);

-- Private profile: when false, clubs can't find this player in a search (they can still ask to join a club).
alter table public.players add column findable boolean not null default true;
grant select (findable) on public.players to authenticated;

alter table public.clubs enable row level security;
alter table public.club_members enable row level security;
revoke all on public.clubs, public.club_members from public, anon, authenticated;
grant all on public.clubs, public.club_members to service_role;

-- The tour club, with everyone on the roster; commissioners are its admins.
insert into public.clubs (name, status, is_tour) values ('Huntsville Golf Tour', 'active', true);
insert into public.club_members (club_id, player_id, status, role)
  select c.id, p.id, 'active', case when p.is_commissioner then 'admin' else 'member' end
  from public.clubs c cross join public.players p
  where c.is_tour and p.on_tour;

-- Keep players.on_tour in step with the tour club both ways.
create or replace function public.sync_tour_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  tour uuid;
begin
  select id into tour from public.clubs where is_tour;
  if tour is null then return null; end if;
  if tg_table_name = 'club_members' then
    if tg_op = 'DELETE' then
      if old.club_id = tour then update public.players set on_tour = false where id = old.player_id and on_tour; end if;
    elsif new.club_id = tour then
      update public.players set on_tour = (new.status = 'active') where id = new.player_id and on_tour <> (new.status = 'active');
    end if;
  else -- players: added to the roster by a commissioner (or taken off)
    if new.on_tour then
      insert into public.club_members (club_id, player_id, status, role)
        values (tour, new.id, 'active', case when new.is_commissioner then 'admin' else 'member' end)
        on conflict (club_id, player_id) do update set status = 'active';
    elsif tg_op = 'UPDATE' and old.on_tour then
      delete from public.club_members where club_id = tour and player_id = new.id;
    end if;
  end if;
  return null;
end $$;

create trigger club_members_tour_sync after insert or update or delete on public.club_members
  for each row execute function public.sync_tour_membership();
create trigger players_tour_sync after insert or update of on_tour on public.players
  for each row execute function public.sync_tour_membership();

-- Merging two players (0048) moves rows to the kept player; where both are on the same club the kept player's row
-- wins and the duplicate's goes with the duplicate.
create or replace function public.club_members_merge_skip() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.player_id <> old.player_id
     and exists (select 1 from public.club_members m where m.club_id = new.club_id and m.player_id = new.player_id) then
    return null;
  end if;
  return new;
end $$;
create trigger club_members_merge_skip before update of player_id on public.club_members
  for each row execute function public.club_members_merge_skip();

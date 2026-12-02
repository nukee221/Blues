-- 0047_cup_matches.sql — the matches of a team cup (Hackers Cup, Ryder Cup style), for past cups typed in from
-- the score sheets: each tee time's best ball, alternate shot and singles, who played, and the points each team won.
-- side_a is the event's first team (teams.sort_order 0), side_b the second. Players read them for visible events;
-- only commissioner server actions (service role) write.

create table public.cup_matches (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event_id   uuid not null references public.events (id) on delete cascade,
  sort_order int not null default 0,
  label      text not null check (char_length(label) between 1 and 30),
  segment    text not null check (segment in ('best_ball', 'alt_shot', 'singles', 'other')),
  side_a     uuid[] not null check (cardinality(side_a) between 1 and 4),
  side_b     uuid[] not null check (cardinality(side_b) between 1 and 4),
  points_a   numeric(3,1) not null check (points_a >= 0 and points_a <= 4),
  points_b   numeric(3,1) not null check (points_b >= 0 and points_b <= 4),
  note       text null check (char_length(note) <= 30)
);
create index cup_matches_event_id_idx on public.cup_matches (event_id);

alter table public.cup_matches enable row level security;
revoke all on public.cup_matches from public, anon, authenticated;
grant select on public.cup_matches to authenticated;
grant all on public.cup_matches to service_role;
create policy cup_matches_select on public.cup_matches for select to authenticated using (public.event_visible(event_id));

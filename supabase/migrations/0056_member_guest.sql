-- 0056_member_guest.sql — member/guest and member/member tournaments (Batch 5 step 4).
--
-- A member/guest event is a stroke-play best-ball event with teams of 2 and events.mg_match_holes set:
--   * events.mg_match_holes: 6, 9 or 18 — the length of each round-robin match (null = not member/guest).
--   * events.mg_format: how a hole is won: 'four_ball' (better net ball); 'scramble' and 'alt_shot' are reserved
--     for the next step (one score per team on the card).
--   * teams.flight: the team's flight (A–D); teams play a round-robin within their flight.
--   * mg_matches: the schedule — round, segment (0 = first match of the round) and the two teams. Made by the
--     commissioner; results are worked out from the cards when shown (win 1, halve ½).
--   * events.mg_winner_team_id: the overall winner after the flight winners' shoot-out (typed by the commissioner).
-- Players read the schedule of visible (non-draft) events; only commissioner server actions (service role) write.

alter table public.events
  add column mg_match_holes int null check (mg_match_holes in (6, 9, 18)),
  add column mg_format text not null default 'four_ball' check (mg_format in ('four_ball', 'scramble', 'alt_shot')),
  add column mg_winner_team_id uuid null references public.teams(id) on delete set null;

alter table public.teams
  add column flight text null check (flight in ('A', 'B', 'C', 'D'));

create table public.mg_matches (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  round_number int not null check (round_number between 1 and 10),
  segment int not null check (segment between 0 and 2),
  team_a uuid not null references public.teams(id) on delete cascade,
  team_b uuid not null references public.teams(id) on delete cascade,
  check (team_a <> team_b)
);
create index mg_matches_event_idx on public.mg_matches (event_id);

alter table public.mg_matches enable row level security;
create policy mg_matches_read on public.mg_matches for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status <> 'draft'));

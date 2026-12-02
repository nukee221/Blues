-- 0044_past_matches.sql — Batch 4 step 6c: past match play events and team cups (Hackers Cup) imported.
--
--   * match_results: each match of an imported match play event (Squabbit has no bracket to rebuild): the round,
--     pod or playoff, the two players, the winner (null with halved, or null when not known), a forfeit, the day
--     and course. Players read them for visible events; only commissioner server actions (service role) write.
--   * teams.score: a team cup's final score (e.g. Blue 11.5, Red 8.5).
--   * events.played_on: the day of an imported event that has no rounds (match play, team cups).

alter table public.events add column played_on date null;
alter table public.teams add column score numeric(4,1) null check (score >= 0);

create table public.match_results (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  event_id      uuid not null references public.events (id) on delete cascade,
  round_number  int not null check (round_number between 1 and 20),
  stage         text not null default 'pod' check (stage in ('pod', 'playoff')),
  pod           int null check (pod between 1 and 32),
  player_a      uuid not null references public.players (id) on delete cascade,
  player_b      uuid not null references public.players (id) on delete cascade,
  winner        uuid null references public.players (id) on delete set null,
  halved        boolean not null default false,
  forfeit       boolean not null default false,
  played_on     date null,
  course        text null check (char_length(course) <= 120),
  check (player_a <> player_b),
  check (not (halved and winner is not null)),
  check (winner is null or winner = player_a or winner = player_b)
);
create index match_results_event_id_idx on public.match_results (event_id);
create index match_results_player_a_idx on public.match_results (player_a);
create index match_results_player_b_idx on public.match_results (player_b);

alter table public.match_results enable row level security;
revoke all on public.match_results from public, anon, authenticated;
grant select on public.match_results to authenticated;
grant all on public.match_results to service_role;
create policy match_results_select on public.match_results for select to authenticated using (public.event_visible(event_id));

-- Club weekly money games (Stephen's friend, 2026-12-08). Any active member of a club can set one up: the same game
-- every week on its day at one course. Members sign up for each week until they tee off; every signed-up member's
-- 18-hole everyday round at that course that day counts. One pot across all groups, paid by skins across the
-- field, by low-score places, or both. The app keeps the money list; cash changes hands at the club.
-- Read and written only by server actions (service role), so RLS is on with no policies.
create table public.club_weekly_games (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  club_id       uuid not null references public.clubs (id) on delete cascade,
  created_by    uuid references public.players (id) on delete set null,
  name          text not null check (char_length(btrim(name)) between 2 and 40),
  weekday       int not null check (weekday between 0 and 6),            -- 0 = Sunday
  course_id     uuid not null references public.courses (id) on delete cascade,
  buy_in_cents  int not null default 0 check (buy_in_cents between 0 and 100000),
  payout        text not null default 'skins' check (payout in ('skins', 'places', 'both')),
  skins_share   int not null default 50 check (skins_share between 0 and 100), -- percent of the pot for skins with 'both'
  places        int[] not null default '{50,30,20}',                     -- percent of the places pot for 1st, 2nd, ...
  counts        text not null default 'net' check (counts in ('net', 'gross')),
  percent       int not null default 100 check (percent between 0 and 100),
  off_low       boolean not null default false,
  active        boolean not null default true,
  check (cardinality(places) between 1 and 5)
);
create index club_weekly_games_club_idx on public.club_weekly_games (club_id);
create index club_weekly_games_course_idx on public.club_weekly_games (course_id);
create index club_weekly_games_created_by_idx on public.club_weekly_games (created_by);

create table public.club_weekly_signups (
  game_id     uuid not null references public.club_weekly_games (id) on delete cascade,
  play_date   date not null,
  player_id   uuid not null references public.players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (game_id, play_date, player_id)
);
create index club_weekly_signups_player_idx on public.club_weekly_signups (player_id);

alter table public.club_weekly_games enable row level security;
alter table public.club_weekly_signups enable row level security;
revoke all on public.club_weekly_games, public.club_weekly_signups from public, anon, authenticated;
grant all on public.club_weekly_games, public.club_weekly_signups to service_role;

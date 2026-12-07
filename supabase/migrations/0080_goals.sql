-- Goals (Batch 7 step 9): each player's own targets, private to them.
--   kind: handicap (index), average (18-hole score), break (an 18-hole score under target), fairways (% hit), greens
--   (% in regulation), putts (per 18), updown (% up and down when missing the green), threeputts (per 18), penalties
--   (per 18).
--   measure: the rounds it's judged on: the last 5, 10 or 20 rounds, or this season (since Jan 1). "break" counts any
--   round since the goal was set.
--   practice: whether practice rounds count toward it.
--   start_value: where I was when I set it (for the progress bar). achieved_at / achieved_value / achieved_round: when it
--   was reached, and the round that did it (a shared goal shows on that round in the feed).
-- Service role only.
create table public.goals (
  id              uuid primary key default gen_random_uuid(),
  player_id       uuid not null references public.players (id) on delete cascade,
  kind            text not null check (kind in ('handicap', 'average', 'break', 'fairways', 'greens', 'putts', 'updown', 'threeputts', 'penalties')),
  target          numeric(5,1) not null,
  measure         text not null default '10' check (measure in ('5', '10', '20', 'season')),
  practice        boolean not null default false,
  deadline        date,
  start_value     numeric(5,1),
  created_at      timestamptz not null default now(),
  achieved_at     timestamptz,
  achieved_value  numeric(5,1),
  achieved_round  text
);
create index goals_player on public.goals (player_id);
alter table public.goals enable row level security;
-- No policies: only the service role reads or writes goals.

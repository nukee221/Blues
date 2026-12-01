-- Ryder Cup captains' draft (Batch 3 step 2): who is on Red and Blue, in pick order. The captains are
-- pick 0 (added when the commissioner starts the draft); picks 1, 2, … follow the snake order. Everyone
-- reads the draft of a visible event; picks are written by the app's server actions (service role) after
-- checking it is that captain's turn.
create table public.ryder_picks (
  event_id    uuid not null references public.events (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  team        text not null check (team in ('red', 'blue')),
  pick_no     int not null check (pick_no >= 0),
  picked_by   uuid null references public.players (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (event_id, player_id)
);
-- One player per pick number (captains share pick 0, one per team).
create unique index ryder_picks_pick_idx on public.ryder_picks (event_id, pick_no) where pick_no > 0;
create unique index ryder_picks_captain_idx on public.ryder_picks (event_id, team) where pick_no = 0;

alter table public.ryder_picks enable row level security;
revoke all on public.ryder_picks from public, anon, authenticated;
grant select on public.ryder_picks to authenticated;
grant all on public.ryder_picks to service_role;
create policy ryder_picks_select on public.ryder_picks for select to authenticated using (public.event_visible(event_id));

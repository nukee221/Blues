-- Ryder Cup 6-6-6 setup (Batch 3 step 1; rules in docs/formats/ryder-cup.md): an event with
-- format 'ryder_cup' has two captains (Red and Blue), the team that drafts first, and its season points
-- (per match point won, and a bonus for each player on the winning team). Gross, one round.
alter table public.events
  add column rc_red_captain uuid null references public.players (id) on delete set null,
  add column rc_blue_captain uuid null references public.players (id) on delete set null,
  add column rc_first_pick text null check (rc_first_pick in ('red', 'blue')),
  add column rc_points_per_point numeric(6, 2) null check (rc_points_per_point >= 0),
  add column rc_winner_bonus numeric(6, 2) null check (rc_winner_bonus >= 0),
  add constraint events_rc_captains_differ check (rc_red_captain is null or rc_blue_captain is null or rc_red_captain <> rc_blue_captain);

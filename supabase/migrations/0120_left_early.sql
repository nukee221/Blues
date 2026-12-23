-- Left early on everyday rounds (Stephen, 2026-12-22; HQ #34). For Builder.
-- casual_round_players.left_after_hole: the last hole the player finished before leaving; null = still playing (every
-- existing row). left_at and left_by: when, and which player (the round's owner) marked it. No score is changed.
-- Safe to run more than once. Changes no existing rows.
-- Number: 0097 to 0119 are used by the unreleased tournament branch.

alter table public.casual_round_players
  add column if not exists left_after_hole int,
  add column if not exists left_at timestamptz,
  add column if not exists left_by uuid references public.players(id) on delete set null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'casual_round_players_left_early' and conrelid = 'public.casual_round_players'::regclass) then
    alter table public.casual_round_players add constraint casual_round_players_left_early
      check ((left_after_hole is null) = (left_at is null) and (left_after_hole is null or left_after_hole between 1 and 18));
  end if;
end $$;
create index if not exists casual_round_players_left_by_idx on public.casual_round_players (left_by) where left_by is not null;

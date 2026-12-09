-- Hole timer + Nudge for everyday rounds (Terry's list, 2026-12-08). For Builder.
-- clock_started_at: when the group teed off (the "Start the clock" button, or the first finished hole).
-- pace_minutes: the group's target for 18 holes (default 4:15). nudged_at / nudged_by: the last "pick up the pace" nudge.
-- Safe to run more than once. Changes no existing rows.

alter table public.casual_rounds add column if not exists clock_started_at timestamptz;
alter table public.casual_rounds add column if not exists pace_minutes integer not null default 255;
alter table public.casual_rounds add column if not exists nudged_at timestamptz;
alter table public.casual_rounds add column if not exists nudged_by uuid references public.players(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'casual_rounds_pace_minutes_check') then
    alter table public.casual_rounds add constraint casual_rounds_pace_minutes_check check (pace_minutes between 120 and 420);
  end if;
end $$;

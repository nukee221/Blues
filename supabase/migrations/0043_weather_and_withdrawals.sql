-- 0043_weather_and_withdrawals.sql — Batch 4 step 7b: rain, suspended play, injuries, make-up rounds.
--
--   * rounds.holes_counted: a rain-shortened round counts only these hole numbers (the
--     commissioner decides: front 9, back 9, or the holes every player finished). Null = all.
--   * rounds.suspended_at: play suspended (storm); score entry is refused until resumed.
--     Scores already entered stay, so each group finishes later from where it stopped.
--   * groups.play_date: a make-up group plays the round on its own day (null = the round's date).
--   * registrations.wd_points / wd_note: a player withdrawn mid-event (injury). 'none' = no
--     points; 'last' = placed behind every finisher (tied with other such players). Null = not withdrawn.

alter table public.rounds
  add column holes_counted int[] null check (holes_counted is null or cardinality(holes_counted) between 1 and 18),
  add column suspended_at timestamptz null;

alter table public.groups add column play_date date null;
-- groups has column grants (0002, the code stays hidden): players may read the make-up day.
grant select (play_date) on public.groups to authenticated;

alter table public.registrations
  add column wd_points text null check (wd_points in ('none', 'last')),
  add column wd_note text null check (char_length(wd_note) <= 200);

-- Scores cannot be entered or changed while the round's play is suspended.
create or replace function public.scores_suspended_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.groups g join public.rounds r on r.id = g.round_id
    where g.id = new.group_id and r.suspended_at is not null
  ) then
    raise exception 'play_suspended: play is suspended; scores can be entered when it resumes'
      using errcode = 'HGSUS';
  end if;
  return new;
end
$$;

create trigger scores_suspended_guard
  before insert or update on public.scores
  for each row execute function public.scores_suspended_guard();

revoke all on function public.scores_suspended_guard() from public, anon, authenticated;

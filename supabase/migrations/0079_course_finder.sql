-- Course finder (Batch 7 step 8): courses near me on Start a round, par and yards for 18 / front / back, a
-- recommended tee, my history at the course, favorites, and players adding a course from GolfCourseAPI.
--   * courses.gcapi_id / city / state / address: the GolfCourseAPI match (its location fills lat / lon when the course
--     has no map centre). location_checked_at: when the lookup last ran, so a course with no match is not looked up
--     again for 30 days (the free plan allows about 35 calls a day). added_by: the player who added it (null for the
--     commissioner's courses).
--   * tees.yards and holes.yards: scorecard yardage from GolfCourseAPI; null until known.
--   * course_favorites: my starred courses, pinned to the top. Service role only.
alter table public.courses
  add column gcapi_id text unique,
  add column city text,
  add column state text,
  add column address text,
  add column location_checked_at timestamptz,
  add column added_by uuid references public.players (id) on delete set null;

alter table public.tees add column yards int check (yards between 500 and 9000);
alter table public.holes add column yards int check (yards between 30 and 800);

create table public.course_favorites (
  player_id   uuid not null references public.players (id) on delete cascade,
  course_id   uuid not null references public.courses (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (player_id, course_id)
);
alter table public.course_favorites enable row level security;
-- No policies: only the service role reads or writes favorites.

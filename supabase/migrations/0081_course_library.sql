-- Course library (Stephen, 2026-12-07): add every course state by state, one part of a state each week, starting
-- with Alabama. Two lists are checked against each other: OpenStreetMap golf courses and a list made by hand from
-- public course directories (src/data/courseLibrary). Each name is then looked up in GolfCourseAPI and added
-- straight into the app with its tees, or linked to the course already here.
--   * courses.closed_at: a course that has closed. Hidden from Start a round; past rounds there are kept.
--   * course_library: one row per course name in a part of a state, with what happened to it. Service role only.
alter table public.courses add column closed_at timestamptz;

create table public.course_library (
  id          uuid primary key default gen_random_uuid(),
  state       text not null,
  part        int not null check (part between 1 and 12),
  name        text not null,
  city        text,
  lat         numeric(9,6),
  lon         numeric(9,6),
  -- Where the name came from: OpenStreetMap, the hand-made list, or both.
  source      text not null check (source in ('osm', 'list', 'both')),
  access      text not null default 'unknown' check (access in ('public', 'private', 'military', 'resort', 'unknown')),
  -- The hand-made list says this course has closed: never added.
  list_closed boolean not null default false,
  status      text not null default 'queued' check (status in ('queued', 'added', 'linked', 'no_match', 'incomplete', 'closed', 'error')),
  course_id   uuid references public.courses (id) on delete set null,
  gcapi_id    text,
  note        text,
  -- GolfCourseAPI calls spent on this row, and when (the library keeps to a daily share of the free plan).
  calls       int not null default 0,
  checked_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (state, part, name)
);
create index course_library_queue on public.course_library (status, state, part);
create index course_library_checked on public.course_library (checked_at);
alter table public.course_library enable row level security;
-- No policies: only the service role reads or writes the library.

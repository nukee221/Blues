-- Hole map (Batch 7 step 7): green, bunker and water outlines for the satellite hole map, front and back of the green
-- placed by hand where there is no outline, and each player's private hole notes.
--   * course_features: outlines from OpenStreetMap (imported by the commissioner on Admin › Courses › Course map).
--     ring is a closed list of [lat, lon] pairs. Holes are matched at view time from the course's tee and green points,
--     so moving a point never leaves an outline on the wrong hole.
--   * course_points.kind also takes 'front' and 'back' (the commissioner's fallback when OSM has no green outline).
--   * hole_notes: one note per player, course and hole. Private: service role only, read and written by the app for
--     the signed-in player.
create table public.course_features (
  id          bigint generated always as identity primary key,
  course_id   uuid not null references public.courses (id) on delete cascade,
  kind        text not null check (kind in ('green', 'bunker', 'water')),
  ring        jsonb not null,
  osm_way     bigint,
  source      text not null default 'osm' check (source in ('osm', 'admin')),
  updated_at  timestamptz not null default now()
);
create index course_features_course on public.course_features (course_id);
create unique index course_features_osm on public.course_features (course_id, osm_way) where osm_way is not null;
alter table public.course_features enable row level security;
create policy course_features_read on public.course_features for select to authenticated using (true);
grant select on public.course_features to authenticated;

alter table public.course_points drop constraint course_points_kind_check;
alter table public.course_points add constraint course_points_kind_check check (kind in ('tee', 'green', 'front', 'back'));

create table public.hole_notes (
  player_id   uuid not null references public.players (id) on delete cascade,
  course_id   uuid not null references public.courses (id) on delete cascade,
  hole        int not null check (hole between 1 and 18),
  body        text not null check (char_length(body) between 1 and 500),
  updated_at  timestamptz not null default now(),
  primary key (player_id, course_id, hole)
);
alter table public.hole_notes enable row level security;
-- No policies: only the service role reads or writes notes.

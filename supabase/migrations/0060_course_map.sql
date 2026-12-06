-- Course map (Batch 6 step 1): where each hole's tee and green are, with USGS elevation, for GPS and
-- "plays like" yardage. The commissioner places them on Admin › Courses › (course) › Course map.
--   * courses.lat / lon: map centre; osm_relation: the OpenStreetMap golf course outline, if known.
--   * course_points: one tee and one green per hole (kind), elevation in feet from USGS 3DEP; confidence and
--     note come from a hand match (seeded courses), null when the commissioner placed the point.
alter table public.courses
  add column lat double precision,
  add column lon double precision,
  add column osm_relation bigint;

create table public.course_points (
  course_id   uuid not null references public.courses (id) on delete cascade,
  hole        int not null check (hole between 1 and 18),
  kind        text not null check (kind in ('tee', 'green')),
  lat         double precision not null,
  lon         double precision not null,
  elev_ft     numeric(6,1),
  osm_way     bigint,
  confidence  text check (confidence in ('high', 'medium', 'low')),
  note        text,
  updated_at  timestamptz not null default now(),
  primary key (course_id, hole, kind)
);
alter table public.course_points enable row level security;
create policy course_points_read on public.course_points for select to authenticated using (true);
grant select on public.course_points to authenticated;

-- Goose Pond, Lake Course (Scottsboro, AL): matched by hand from OSM relation 3303849 and the club's scorecard
-- (Builder, 2026-12-06). Holes 5, 7, 9, 10, 11, 14, 15 are medium confidence (alternate tees); 14 is the least sure.
-- Uses the tour's existing course if one is named like "Goose Pond ... Lake", else adds the course (tees to be added).
do $$
declare c uuid;
begin
  select id into c from public.courses where name ilike '%goose pond%' and name ilike '%lake%' order by created_at limit 1;
  if c is null then
    insert into public.courses (name) values ('Goose Pond – Lake Course') returning id into c;
  end if;
  update public.courses set lat = 34.586558, lon = -86.077737, osm_relation = 3303849 where id = c;
  insert into public.course_points (course_id, hole, kind, lat, lon, elev_ft, osm_way, confidence, note)
  select c, v.* from (values
    (1, 'tee', 34.588628, -86.0807196, 622.8, 988032727, 'high', 'tee on fairway axis (back-extension of 18814337); 358y straight'),
    (1, 'green', 34.5897823, -86.0774341, 611.9, 988032730, 'high', null),
    (2, 'tee', 34.5901237, -86.0785764, 620.2, 1349998414, 'high', 'top E-W fairway 18814339; straight 514y'),
    (2, 'green', 34.5902935, -86.0734428, 613.1, 805472530, 'high', null),
    (3, 'tee', 34.5898434, -86.0733137, 602.2, 988033846, 'high', 'NE shore tee; fairway 18814341 to green'),
    (3, 'green', 34.5891583, -86.0744279, 603.8, 988033848, 'high', null),
    (4, 'tee', 34.5889455, -86.0747889, 613.3, 1349987594, 'medium', 'straight 364y; via fairway 18814343 ~371y; bend direction not verified'),
    (4, 'green', 34.5859558, -86.0746199, 610.3, 988093192, 'medium', null),
    (5, 'tee', 34.5865324, -86.0752481, 620.2, 988094097, 'medium', 'via fairway 988093194 ~342y; pond C beside green; T32 is alt tee'),
    (5, 'green', 34.5878407, -86.078242, 604.8, 988093196, 'medium', null),
    (6, 'tee', 34.5874498, -86.0786482, 599.6, 988093199, 'high', 'fairway 18814340 on corridor; big lake on right'),
    (6, 'green', 34.5858253, -86.0758511, 610.6, 988093202, 'high', null),
    (7, 'tee', 34.5860013, -86.0750493, 615.1, 988094096, 'medium', 'fairway 18814342; T32 (489y) is alt tee'),
    (7, 'green', 34.5901041, -86.0754714, 642.4, 988094099, 'medium', null),
    (8, 'tee', 34.5896688, -86.0759342, 642.3, 988094102, 'high', 'tee near G2; fairway apron 18814336'),
    (8, 'green', 34.5883253, -86.0764616, 618.1, 988407073, 'high', null),
    (9, 'tee', 34.5888763, -86.0771189, 609.0, 988407074, 'medium', 'green is the unlabeled inner ring in fairway 18814338 (not tagged golf=green); 380y'),
    (9, 'green', 34.5880864, -86.0807796, 619.1, 988407082, 'medium', null),
    (10, 'tee', 34.5879232, -86.0821091, 614.6, 988408195, 'medium', 'tee ladder T19/T21/T20/T22/T27; alt tees T20 (550y), T21 (553y)'),
    (10, 'green', 34.5836277, -86.0825686, 606.3, 988408200, 'medium', null),
    (11, 'tee', 34.5834759, -86.082143, 603.4, 988408201, 'medium', 'fairway 18814347; centroid 430y vs card 415'),
    (11, 'green', 34.5869066, -86.0810926, 614.4, 988408763, 'medium', null),
    (12, 'tee', 34.5864746, -86.0804443, 607.0, 1349987601, 'high', '367y straight = card; fairway 18814334'),
    (12, 'green', 34.5835868, -86.0814926, 604.0, 992047417, 'high', null),
    (13, 'tee', 34.5833718, -86.0810219, 598.9, 992047421, 'high', 'carry over lake cove; 168y'),
    (13, 'green', 34.583758, -86.0794096, 601.7, 992047425, 'high', null),
    (14, 'tee', 34.5841109, -86.0788027, 602.1, 992047426, 'medium', 'via fairway 18814330 ~335y; straight 315y'),
    (14, 'green', 34.5820426, -86.0769068, 603.6, 992047430, 'medium', null),
    (15, 'tee', 34.5819231, -86.0765074, 599.9, 1349987604, 'medium', 'via fairway 18814332 ~469y; east shore'),
    (15, 'green', 34.5854634, -86.0747372, 603.3, 992047439, 'medium', null),
    (16, 'tee', 34.5854481, -86.0753693, 600.9, 992047441, 'high', 'carry over SE bay; 194y; tee 16 near green 15'),
    (16, 'green', 34.5838904, -86.0757725, 600.9, 992047446, 'high', null),
    (17, 'tee', 34.5834391, -86.0761695, 610.9, 992047447, 'high', 'peninsula green; via fairway 18531082 ~357y'),
    (17, 'green', 34.5859596, -86.077982, 599.8, 992047451, 'high', null),
    (18, 'tee', 34.5855677, -86.0787523, 600.4, 992047453, 'medium', 'via fairway 18814346 ~352y; crosses water'),
    (18, 'green', 34.587678, -86.0811254, 620.6, 992047459, 'medium', null)
  ) as v(hole, kind, lat, lon, elev_ft, osm_way, confidence, note)
  on conflict (course_id, hole, kind) do nothing;
end $$;

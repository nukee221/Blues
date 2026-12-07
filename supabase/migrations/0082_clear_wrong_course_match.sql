-- Clear a wrong GolfCourseAPI match (2026-12-07): the background lookup matched a hand-added course ("Colonial") to a
-- course in Australia by name. The match also filled the town, state, address, scorecard yards and, when the course
-- had no map centre, its location. Clear all of that for any course matched outside the US by this lookup (an
-- Australian address, or a location south of the equator). The course, its tees, pars, stroke index and every round
-- played there are kept. The lookup now only accepts a match within 25 miles of the course, or within 250 miles of
-- Huntsville when the course has no location, so it won't match it again.
create temporary table wrong_match as
  select id, lat from public.courses
  where gcapi_id is not null and (address ilike '%australia%' or lat < 0);

-- Yards for hand-added courses only ever come from the lookup: clear them too.
update public.holes set yards = null
where tee_id in (select t.id from public.tees t join wrong_match w on w.id = t.course_id);
update public.tees set yards = null where course_id in (select id from wrong_match);

update public.courses c set
  gcapi_id = null, city = null, state = null, address = null,
  lat = case when w.lat < 0 then null else c.lat end,
  lon = case when w.lat < 0 then null else c.lon end,
  location_checked_at = now()
from wrong_match w where c.id = w.id;

drop table wrong_match;

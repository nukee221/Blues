-- Read-only preview for 0087_golfcore_and_course_merge.sql: run before the migration. Changes nothing.
with pairs(keep, drop_id, suffix, label) as (values
  ('e360e96d-2095-49d1-97bf-0d7e84807e6a'::uuid, 'a8698cc2-176e-457c-b515-cb56636c83aa'::uuid, '(old import)', '#4 Lake -> #3 Goose Pond Colony'),
  ('5db1e249-8861-4619-86ba-6bc2ef127690'::uuid, '31ed0252-20f9-45fb-ba1f-a6babb9c13e3'::uuid, '(old import)', '#12 -> #14 Highlands'),
  ('5db1e249-8861-4619-86ba-6bc2ef127690'::uuid, 'e52f357e-5b98-4222-9ec9-0cd73ec32b83'::uuid, '(old import)', '#7 -> #14 Highlands'),
  ('5db1e249-8861-4619-86ba-6bc2ef127690'::uuid, '591656d0-0846-4e05-996b-e3fa8e76c218'::uuid, '(old import)', '#9 Teal -> #14 Highlands'),
  ('d415c01d-6686-4f72-88d0-7257acd6b23a'::uuid, '61ae966e-3e22-42f5-be01-06176edc5a15'::uuid, '(old card)',   '#8 -> #13 River')
)
-- 1. Courses: kept and to be deleted.
select 'course' as what, p.label, kc.name as kept, dc.name as deleted, null::text as tee, null::bigint as n
from pairs p left join public.courses kc on kc.id = p.keep left join public.courses dc on dc.id = p.drop_id
union all
-- 2. Tees that move, with their rounds (tour and everyday). A name already on the kept course gets the suffix.
select 'tee moves', p.label, null, null,
  t.name || ' (' || t.rating || '/' || t.slope || ')' ||
    case when exists (select 1 from public.tees x where x.course_id = p.keep and lower(x.name) = lower(t.name)) then ' -> ' || t.name || ' ' || p.suffix else '' end,
  (select count(*) from public.rounds r where r.tee_id = t.id) + (select count(*) from public.casual_rounds c where c.tee_id = t.id)
from pairs p join public.tees t on t.course_id = p.drop_id
union all
-- 3. Other rows that point at the duplicate.
select 'map points', p.label, null, null, null, (select count(*) from public.course_points x where x.course_id = p.drop_id) from pairs p
union all select 'outlines', p.label, null, null, null, (select count(*) from public.course_features x where x.course_id = p.drop_id) from pairs p
union all select 'hole notes', p.label, null, null, null, (select count(*) from public.hole_notes x where x.course_id = p.drop_id) from pairs p
union all select 'favorites', p.label, null, null, null, (select count(*) from public.course_favorites x where x.course_id = p.drop_id) from pairs p
union all select 'course library', p.label, null, null, null, (select count(*) from public.course_library x where x.course_id = p.drop_id) from pairs p
union all select 'weekly games', p.label, null, null, null, (select count(*) from public.club_weekly_games x where x.course_id = p.drop_id) from pairs p
order by 2, 1;

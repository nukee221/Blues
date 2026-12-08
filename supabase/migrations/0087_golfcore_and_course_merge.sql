-- GolfCore source + duplicate course cleanup (Stephen, 2026-12-08; plan in HANDOFF "For Claude: GolfCore course
-- import + duplicate merge"). Preview first: supabase/previews/0087_preview.sql (read-only).
--   * courses.golfcore_slug / golfcore_url: the GolfCore course a commissioner confirmed, for the credit link
--     ("Course data from GolfCore" linking to golfcore_url, required by GolfCore's free terms).
--   * merge_courses(keep, drop, actor, tee_suffix): one course listed twice becomes one. Rounds point at tees, so the
--     duplicate's tees MOVE to the kept course unchanged (rating, slope, par, stroke index and every past round stay
--     exactly as they were). A moved tee whose name the kept course already has is renamed "<name> <tee_suffix>".
--     Every other link to the duplicate (map points, outlines, hole notes, favorites, course library, weekly games) is
--     repointed; rows that would clash with the kept course's own are dropped. Missing location / OSM outline /
--     GolfCourseAPI match / town are copied over. One audit row. Service role only.
--   * Then Stephen's merges (2026-12-08): Lake #4 into Goose Pond Colony; Highlands #12, #7 and the Teal "Highlands"
--     #9 (its own stroke index kept) into RTJ Hampton Cove Highlands; River #8 into the RTJ River course, its tee
--     marked "(old card)". Short names: "Goose Pond Colony – Lake", "Hampton Cove – Highlands", "Hampton Cove – River".
--     Each step runs only if its rows are still there, so running this twice changes nothing more.

alter table public.courses
  add column golfcore_slug text,
  add column golfcore_url text check (golfcore_url is null or golfcore_url like 'https://www.golfcore.org/%');
create unique index courses_golfcore_slug on public.courses (golfcore_slug) where golfcore_slug is not null;

create or replace function public.merge_courses(p_keep uuid, p_drop uuid, p_actor uuid, p_tee_suffix text default '(old import)')
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  k public.courses%rowtype;
  d public.courses%rowtype;
  t record;
  r record;
  ix record;
  new_name text;
  n int;
  i int;
  cond text;
  moved jsonb := '{}'::jsonb;
  tees_moved jsonb := '[]'::jsonb;
begin
  if p_keep = p_drop then
    raise exception 'merge_same: pick two different courses' using errcode = 'HGMRG';
  end if;
  select * into k from public.courses where id = p_keep for update;
  select * into d from public.courses where id = p_drop for update;
  if k.id is null or d.id is null then
    raise exception 'merge_missing: course not found' using errcode = 'HGMRG';
  end if;

  -- 1. Tees move as they are; only a clashing name changes.
  for t in select id, name from public.tees where course_id = p_drop order by name loop
    new_name := t.name;
    i := 1;
    while exists (select 1 from public.tees x where x.course_id = p_keep and lower(x.name) = lower(new_name)) loop
      new_name := t.name || ' ' || p_tee_suffix || case when i > 1 then ' ' || i else '' end;
      i := i + 1;
    end loop;
    update public.tees set course_id = p_keep, name = new_name where id = t.id;
    tees_moved := tees_moved || jsonb_build_object('tee', t.id, 'from', t.name, 'to', new_name);
  end loop;

  -- 2. Every other link to the duplicate, found from the catalog. Rows that would clash with one of the kept
  --    course's own (same unique key apart from the course) are dropped first: the kept course's row wins.
  for r in
    select c.conrelid::regclass as tbl, c.conrelid as rel, a.attname as col, a.attnum as num
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'public.courses'::regclass
      and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1
      and c.conrelid <> 'public.tees'::regclass
  loop
    for ix in
      select x.indkey::int2[] as keys from pg_index x
      where x.indrelid = r.rel and x.indisunique and r.num = any (x.indkey::int2[]) and x.indnatts > 1
    loop
      select string_agg(format('k.%I is not distinct from z.%I', att.attname, att.attname), ' and ')
        into cond
        from pg_attribute att
        where att.attrelid = r.rel and att.attnum = any (ix.keys) and att.attnum <> r.num;
      execute format('delete from %s z where z.%I = $1 and exists (select 1 from %s k where k.%I = $2 and %s)', r.tbl, r.col, r.tbl, r.col, cond)
        using p_drop, p_keep;
    end loop;
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_keep, p_drop;
    get diagnostics n = row_count;
    if n > 0 then moved := moved || jsonb_build_object(r.tbl::text || '.' || r.col, n); end if;
  end loop;

  -- 3. What the kept course lacks comes from the duplicate (gcapi_id is unique: clear it on the duplicate first).
  update public.courses set gcapi_id = null where id = p_drop;
  update public.courses set
    lat = coalesce(k.lat, d.lat),
    lon = case when k.lat is null then d.lon else k.lon end,
    osm_relation = coalesce(k.osm_relation, d.osm_relation),
    gcapi_id = coalesce(k.gcapi_id, d.gcapi_id),
    city = coalesce(k.city, d.city),
    state = coalesce(k.state, d.state),
    address = coalesce(k.address, d.address)
  where id = p_keep;

  delete from public.courses where id = p_drop;

  insert into public.audit_log (actor_player_id, entity, entity_id, before, after)
  values (p_actor, 'course', p_keep, jsonb_build_object('dropped', d.id, 'dropped_name', d.name),
          jsonb_build_object('action', 'merge_courses', 'kept_name', k.name, 'tees', tees_moved, 'moved', moved));
  return jsonb_build_object('tees', tees_moved, 'moved', moved);
end
$$;

revoke all on function public.merge_courses(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.merge_courses(uuid, uuid, uuid, text) to service_role;

-- Stephen's merges. Kept: #3 Goose Pond Colony, #14 RTJ Hampton Cove Highlands, #13 RTJ River.
do $$
declare
  lake    constant uuid := 'e360e96d-2095-49d1-97bf-0d7e84807e6a';
  high    constant uuid := '5db1e249-8861-4619-86ba-6bc2ef127690';
  river   constant uuid := 'd415c01d-6686-4f72-88d0-7257acd6b23a';
  pair    record;
begin
  for pair in
    select * from (values
      (lake,  'a8698cc2-176e-457c-b515-cb56636c83aa'::uuid, '(old import)'),  -- #4 Goose Pond Colony Resort- Lake Course
      (high,  '31ed0252-20f9-45fb-ba1f-a6babb9c13e3'::uuid, '(old import)'),  -- #12 RTJ Golf Trail At Hampton Cove: Highlands
      (high,  'e52f357e-5b98-4222-9ec9-0cd73ec32b83'::uuid, '(old import)'),  -- #7 Hampton Cove Golf Course - Highlands
      (high,  '591656d0-0846-4e05-996b-e3fa8e76c218'::uuid, '(old import)'),  -- #9 Highlands (Teal; own stroke index kept)
      (river, '61ae966e-3e22-42f5-be01-06176edc5a15'::uuid, '(old card)')     -- #8 Hampton Cove- River Course
    ) as v(keep, drop_id, suffix)
  loop
    if exists (select 1 from public.courses where id = pair.keep) and exists (select 1 from public.courses where id = pair.drop_id) then
      perform public.merge_courses(pair.keep, pair.drop_id, null, pair.suffix);
    end if;
  end loop;
  update public.courses set name = 'Goose Pond Colony – Lake' where id = lake;
  update public.courses set name = 'Hampton Cove – Highlands' where id = high;
  update public.courses set name = 'Hampton Cove – River' where id = river;
end
$$;

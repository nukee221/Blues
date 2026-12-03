-- 0048_merge_players.sql — two player records that are the same person (an import added "David Edwards" next to
-- "Dave Edwards"): the commissioner merges them. Everything that points at the duplicate (scores, cards, points,
-- sign-ups, teams, matches, follows, chat …) moves to the player kept; then the duplicate is removed.
--
--   * merge_players(p_keep, p_drop, p_actor): service role only (the commissioner action calls it). One transaction:
--     any clash (both in the same event, two sign-ins) undoes everything and says why.
--   * Every foreign key to players is found from the catalog, so a table added later is merged too.
--     A table keyed by the player alone (one row per player: profile, chat read mark) keeps the kept player's row.
--   * cup_matches.side_a / side_b (uuid arrays, 0047) are rewritten.
--   * The duplicate's sign-in (email, auth user) moves to the kept player when the kept one has none.
--   * Signed cards: the score and scorer guards allow it inside the merge (hgt.allow_locked_edit, as admin_edit_score).

create or replace function public.groups_scorer_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.scorer_player_id is distinct from old.scorer_player_id then
    if (old.locked or old.signed_at is not null) and coalesce(current_setting('hgt.allow_locked_edit', true), '') <> 'on' then
      raise exception 'card_locked: the scorer of a signed card cannot change' using errcode = 'HGLCK';
    end if;
    if coalesce(current_setting('hgt.allow_locked_edit', true), '') <> 'on' then
      delete from public.signatures where group_id = new.id;
    end if;
  end if;
  return new;
end
$$;

create or replace function public.merge_players(p_keep uuid, p_drop uuid, p_actor uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  k public.players%rowtype;
  d public.players%rowtype;
  r record;
  n int;
  moved jsonb := '{}'::jsonb;
  single_key boolean;
begin
  if p_keep = p_drop then
    raise exception 'merge_same: pick two different players' using errcode = 'HGMRG';
  end if;
  select * into k from public.players where id = p_keep for update;
  select * into d from public.players where id = p_drop for update;
  if k.id is null or d.id is null then
    raise exception 'merge_missing: player not found' using errcode = 'HGMRG';
  end if;
  if k.user_id is not null and d.user_id is not null then
    raise exception 'merge_two_signins: both players have their own sign-in; remove the email from one first' using errcode = 'HGMRG';
  end if;
  if k.email is not null and d.email is not null and k.email <> d.email then
    raise exception 'merge_two_emails: both players have an email; clear the one you do not want first' using errcode = 'HGMRG';
  end if;

  perform set_config('hgt.allow_locked_edit', 'on', true);

  for r in
    select c.conrelid::regclass as tbl, a.attname as col, a.attnum as num, c.conrelid as rel
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'public.players'::regclass
      and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1
  loop
    -- One row per player (the column is the whole primary key): the kept player's row wins.
    select exists (
      select 1 from pg_constraint p where p.conrelid = r.rel and p.contype = 'p' and p.conkey = array[r.num]::int2[]
    ) into single_key;
    if single_key then
      execute format('delete from %s where %I = $1 and exists (select 1 from %s where %I = $2)', r.tbl, r.col, r.tbl, r.col)
        using p_drop, p_keep;
    end if;
    begin
      execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_keep, p_drop;
      get diagnostics n = row_count;
    exception when unique_violation or check_violation then
      raise exception 'merge_clash: both players are in the same % (e.g. the same event or group, or they follow each other): fix that one first', r.tbl
        using errcode = 'HGMRG';
    end;
    if n > 0 then moved := moved || jsonb_build_object(r.tbl::text || '.' || r.col, n); end if;
  end loop;

  -- Team cup matches keep player ids in arrays (0047).
  update public.cup_matches set side_a = array_replace(side_a, p_drop, p_keep) where p_drop = any (side_a);
  update public.cup_matches set side_b = array_replace(side_b, p_drop, p_keep) where p_drop = any (side_b);

  -- The duplicate's sign-in moves over when the kept player has none (emails are unique: clear first).
  delete from public.players where id = p_drop;
  update public.players set
    email = coalesce(k.email, d.email),
    user_id = coalesce(k.user_id, d.user_id),
    handicap_index = coalesce(k.handicap_index, d.handicap_index),
    handicap_source = case when k.handicap_index is null then d.handicap_source else k.handicap_source end
  where id = p_keep;

  insert into public.audit_log (actor_player_id, entity, entity_id, before, after)
  values (p_actor, 'player', p_keep, jsonb_build_object('dropped', d.id, 'dropped_name', d.name, 'dropped_email', d.email),
          jsonb_build_object('action', 'merge_players', 'kept_name', k.name, 'moved', moved));
  return moved;
end
$$;

revoke all on function public.merge_players(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_players(uuid, uuid, uuid) to service_role;

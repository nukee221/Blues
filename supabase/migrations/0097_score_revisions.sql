-- Builder: run on the TEST project first (docs/mobile/STAGING.md). Production only after the reviewer and Stephen say yes.
-- Score revisions and correction history (mobile readiness step 4, reviewer 2026-12-15).
--   * Every score row gets a revision the database raises on each change, and the writer that made it:
--     'device:<hash>' (a scorer phone), 'player:<id>' (everyday rounds), 'commissioner:<player id>', 'import', 'system'.
--     The app sends the revision the phone last saw, so a wrong phone clock or a late offline upload cannot undo a
--     newer score or a commissioner's correction (apps/web/src/lib/scoreRevision.ts).
--   * score_history keeps every change to a league score (before, after, revision, writer, time). Commissioners only.
--   * admin_edit_score marks its writes as the commissioner's.
--   * Everyday rounds: casual_scores gets the same revision and writer. A player's own hole stats are written only by
--     that player and separately from the score, so a score from another phone and a stats edit never undo each other;
--     a stats-only save does not raise the score's revision.

alter table public.scores
  add column revision bigint not null default 1,
  add column writer text not null default 'system',
  add column updated_at timestamptz not null default now();

create or replace function public.scores_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
  else
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger scores_zz_revision
  before insert or update on public.scores
  for each row execute function public.scores_revision();
revoke all on function public.scores_revision() from public, anon, authenticated;

create table public.score_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  score_id uuid not null,
  group_id uuid not null references public.groups (id) on delete cascade,
  player_id uuid not null,
  hole int not null,
  gross_before int,
  gross_after int not null,
  revision bigint not null,
  writer text not null
);
create index score_history_group_idx on public.score_history (group_id, at);

alter table public.score_history enable row level security;
revoke all on public.score_history from anon, authenticated;
grant select on public.score_history to authenticated;
create policy score_history_commissioner_select on public.score_history
  for select to authenticated using (public.is_commissioner());

create or replace function public.scores_history()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.gross is distinct from old.gross then
    insert into public.score_history (score_id, group_id, player_id, hole, gross_before, gross_after, revision, writer)
    values (new.id, new.group_id, new.player_id, new.hole, case when tg_op = 'UPDATE' then old.gross end, new.gross, new.revision, new.writer);
  end if;
  return null;
end
$$;
create trigger scores_history
  after insert or update on public.scores
  for each row execute function public.scores_history();
revoke all on function public.scores_history() from public, anon, authenticated;

-- Same as 0004, plus the writer.
create or replace function public.admin_edit_score(p_group uuid, p_player uuid, p_hole int, p_gross int, p_actor uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_before int;
  v_had boolean;
  v_id uuid;
begin
  if not exists (select 1 from public.groups g where g.id = p_group) then
    raise exception 'group_not_found' using errcode = 'HGNFD';
  end if;
  if not exists (select 1 from public.group_players gp where gp.group_id = p_group and gp.player_id = p_player) then
    raise exception 'not_in_group' using errcode = 'HGNIG';
  end if;
  select s.gross, true into v_before, v_had from public.scores s
    where s.group_id = p_group and s.player_id = p_player and s.hole = p_hole
    for update;
  perform set_config('hgt.allow_locked_edit', 'on', true);
  insert into public.scores (group_id, player_id, hole, gross, client_ts, writer)
  values (p_group, p_player, p_hole, p_gross, now(), 'commissioner:' || p_actor::text)
  on conflict (group_id, player_id, hole) do update
    set gross = excluded.gross, client_ts = excluded.client_ts, writer = excluded.writer
  returning id into v_id;
  perform set_config('hgt.allow_locked_edit', 'off', true);
  insert into public.audit_log (actor_player_id, entity, entity_id, before, after)
  values (
    p_actor, 'score', v_id,
    case when coalesce(v_had, false)
      then jsonb_build_object('group_id', p_group, 'player_id', p_player, 'hole', p_hole, 'gross', v_before)
    end,
    jsonb_build_object('group_id', p_group, 'player_id', p_player, 'hole', p_hole, 'gross', p_gross)
  );
end
$$;

-- Everyday rounds.
alter table public.casual_scores
  add column revision bigint not null default 1,
  add column writer text not null default 'system';

create or replace function public.casual_scores_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
  elsif new.gross is distinct from old.gross or new.writer is distinct from old.writer then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end
$$;
create trigger casual_scores_zz_revision
  before insert or update on public.casual_scores
  for each row execute function public.casual_scores_revision();
revoke all on function public.casual_scores_revision() from public, anon, authenticated;

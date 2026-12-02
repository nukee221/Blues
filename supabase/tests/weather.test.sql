-- Weather and injuries (0043): no scores while play is suspended; checks on the new columns.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.events (id, season_id, name, event_type, format, status)
  select '00000000-0000-0000-0000-00000000a001', id, 'Storm test', 'regular', 'stroke', 'in_progress' from public.seasons limit 1;
insert into public.rounds (id, event_id, round_number, tee_id, kind)
  select '00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-00000000a001', 1, id, 'stroke' from public.tees limit 1;
insert into public.groups (id, round_id) values ('00000000-0000-0000-0000-00000000a003', '00000000-0000-0000-0000-00000000a002');
insert into public.group_players (group_id, player_id) select '00000000-0000-0000-0000-00000000a003', id from public.players where email = 'player05@example.test';

update public.rounds set suspended_at = now() where id = '00000000-0000-0000-0000-00000000a002';
select throws_ok($$ insert into public.scores (group_id, player_id, hole, gross) select '00000000-0000-0000-0000-00000000a003', id, 1, 4 from public.players where email = 'player05@example.test' $$,
  'HGSUS', null, 'no score while play is suspended');
update public.rounds set suspended_at = null where id = '00000000-0000-0000-0000-00000000a002';
select lives_ok($$ insert into public.scores (group_id, player_id, hole, gross) select '00000000-0000-0000-0000-00000000a003', id, 1, 4 from public.players where email = 'player05@example.test' $$,
  'scores go in once play resumes');
update public.rounds set suspended_at = now() where id = '00000000-0000-0000-0000-00000000a002';
select throws_ok($$ update public.scores set gross = 5 where group_id = '00000000-0000-0000-0000-00000000a003' $$, 'HGSUS', null, 'nor a change');

select lives_ok($$ update public.rounds set holes_counted = '{1,2,3,4,5,6,7,8,9}' where id = '00000000-0000-0000-0000-00000000a002' $$, 'front nine counted');
select throws_ok($$ insert into public.registrations (event_id, player_id, wd_points) select '00000000-0000-0000-0000-00000000a001', id, 'some' from public.players where email = 'player05@example.test' $$, '23514', null, 'wd_points is none or last');
select ok(has_column_privilege('authenticated', 'public.groups', 'play_date', 'select'), 'players can read a make-up day');

select * from finish();
rollback;

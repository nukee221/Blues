-- Merging two player records that are one person (0048).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.players (id, name, handicap_index) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dave Edwards', 18.1),
  ('00000000-0000-0000-0000-0000000000d2', 'David Edwards', null);
insert into public.events (id, season_id, name, event_type, format, status)
  select '00000000-0000-0000-0000-0000000000e1', id, 'Old Open', 'regular', 'stroke', 'final' from public.seasons limit 1;
insert into public.rounds (id, event_id, round_number, tee_id, kind)
  select '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1', 1, id, 'stroke' from public.tees limit 1;
insert into public.groups (id, round_id, scorer_player_id) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2');
insert into public.group_players (group_id, player_id, playing_handicap) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d2', 18);
insert into public.scores (group_id, player_id, hole, gross) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d2', 1, 5);
update public.groups set locked = true, signed_at = now() where id = '00000000-0000-0000-0000-0000000000e3';
insert into public.registrations (event_id, player_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2');
insert into public.points_awards (event_id, player_id, points) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2', 135);

select throws_ok($$ select public.merge_players('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null) $$, 'HGMRG', null, 'not with itself');
select lives_ok($$ select public.merge_players('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', null) $$, 'merge David into Dave');
select is((select count(*)::int from public.players where id = '00000000-0000-0000-0000-0000000000d2'), 0, 'the duplicate is gone');
select is((select player_id from public.scores where group_id = '00000000-0000-0000-0000-0000000000e3'), '00000000-0000-0000-0000-0000000000d1'::uuid, 'a score on a signed card moved');
select is((select scorer_player_id from public.groups where id = '00000000-0000-0000-0000-0000000000e3'), '00000000-0000-0000-0000-0000000000d1'::uuid, 'the scorer of a signed card moved');
select is((select points::numeric from public.points_awards where event_id = '00000000-0000-0000-0000-0000000000e1'), 135::numeric, 'season points moved');
select is((select player_id from public.registrations where event_id = '00000000-0000-0000-0000-0000000000e1'), '00000000-0000-0000-0000-0000000000d1'::uuid, 'the sign-up moved');

-- Both in the same event: refused, nothing changes.
insert into public.players (id, name) values ('00000000-0000-0000-0000-0000000000d3', 'D Edwards');
insert into public.registrations (event_id, player_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d3');
select throws_ok($$ select public.merge_players('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d3', null) $$, 'HGMRG', null, 'both in the same event: refused');
select ok(not has_function_privilege('authenticated', 'public.merge_players(uuid, uuid, uuid)', 'execute'), 'players cannot call it');

select * from finish();
rollback;

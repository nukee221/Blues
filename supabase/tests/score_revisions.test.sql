-- 0097_score_revisions.sql: server revisions, writer, correction history, admin_edit_score writer. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-00000000f971', 'authenticated', 'authenticated', 'rv-player@example.test'),
  ('00000000-0000-0000-0000-00000000f973', 'authenticated', 'authenticated', 'rv-commish@example.test');
insert into public.players (id, user_id, name, email, is_commissioner) values
  ('10000000-0000-0000-0000-00000000f971', '00000000-0000-0000-0000-00000000f971', 'RV Player', 'rv-player@example.test', false),
  ('10000000-0000-0000-0000-00000000f972', null, 'RV Partner', 'rv-partner@example.test', false),
  ('10000000-0000-0000-0000-00000000f973', '00000000-0000-0000-0000-00000000f973', 'RV Commish', 'rv-commish@example.test', true);
insert into public.courses (id, name) values ('20000000-0000-0000-0000-00000000f971', 'RV Course');
insert into public.tees (id, course_id, name, rating, slope, par)
  values ('21000000-0000-0000-0000-00000000f971', '20000000-0000-0000-0000-00000000f971', 'White', 70.0, 120, 72);
insert into public.seasons (id, year) values ('30000000-0000-0000-0000-00000000f971', 2197);
insert into public.events (id, season_id, name, event_type, status)
  values ('40000000-0000-0000-0000-00000000f971', '30000000-0000-0000-0000-00000000f971', 'RV Event', 'regular', 'in_progress');
insert into public.rounds (id, event_id, round_number, tee_id, kind)
  values ('50000000-0000-0000-0000-00000000f971', '40000000-0000-0000-0000-00000000f971', 1, '21000000-0000-0000-0000-00000000f971', 'stroke');
insert into public.groups (id, round_id) values ('60000000-0000-0000-0000-00000000f971', '50000000-0000-0000-0000-00000000f971');
insert into public.group_players (group_id, player_id) values
  ('60000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971'),
  ('60000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f972');

-- Revisions are the server's: an insert is 1 whatever the app sends, every change adds 1.
insert into public.scores (group_id, player_id, hole, gross, writer, revision)
  values ('60000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971', 1, 5, 'device:aaaa', 99);
select is((select revision from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 1::bigint,
  'insert starts at revision 1 (a sent revision is ignored)');
update public.scores set gross = 4, revision = 50 where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971';
select is((select revision from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 2::bigint,
  'an update adds exactly 1');

-- A conditional update on the revision the phone saw: only one of two writers with the same base wins.
update public.scores set gross = 6, writer = 'device:aaaa' where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971' and revision = 2;
update public.scores set gross = 7, writer = 'device:bbbb' where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971' and revision = 2;
select is((select gross from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 6,
  'two scorekeepers on the same revision: the first write wins, the second changes nothing');
select is((select revision from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 3::bigint, 'revision 3 after the winning write');

-- Commissioner correction marks the writer and raises the revision.
select lives_ok($$ select public.admin_edit_score('60000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971', 1, 5, '10000000-0000-0000-0000-00000000f973') $$,
  'commissioner corrects hole 1');
select is((select writer from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 'commissioner:10000000-0000-0000-0000-00000000f973',
  'admin_edit_score marks the commissioner as the writer');
select is((select revision from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 4::bigint, 'correction is revision 4');
-- A late upload made before the correction (base 3) cannot overwrite it.
update public.scores set gross = 8, writer = 'device:aaaa' where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971' and revision = 3;
select is((select gross from public.scores where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971'), 5, 'a stale revision cannot replace the correction');

-- History: every gross change, with before and after, revision and writer.
select is((select count(*)::int from public.score_history where group_id = '60000000-0000-0000-0000-00000000f971'), 4,
  'history has the insert and the three gross changes');
select results_eq(
  $$ select gross_before, gross_after, revision, writer from public.score_history
     where group_id = '60000000-0000-0000-0000-00000000f971' order by id desc limit 1 $$,
  $$ values (6, 5, 4::bigint, 'commissioner:10000000-0000-0000-0000-00000000f973') $$,
  'the correction is in the history with before 6 and after 5');
update public.scores set writer = 'device:cccc' where hole = 1 and group_id = '60000000-0000-0000-0000-00000000f971';
select is((select count(*)::int from public.score_history where group_id = '60000000-0000-0000-0000-00000000f971'), 4,
  'a change that keeps the gross adds no history row');

-- Who can read the history.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000f971","role":"authenticated"}';
select is((select count(*)::int from public.score_history), 0, 'a player cannot read the correction history');
select throws_ok($$ insert into public.score_history (score_id, group_id, player_id, hole, gross_after, revision, writer)
  values (gen_random_uuid(), '60000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971', 2, 3, 1, 'x') $$,
  '42501', null, 'a player cannot write history');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000f973","role":"authenticated"}';
select is((select count(*)::int from public.score_history where group_id = '60000000-0000-0000-0000-00000000f971'), 4, 'a commissioner reads the history');
reset role;

-- Everyday rounds: a stats-only save keeps the score's revision; a gross change raises it.
insert into public.casual_rounds (id, created_by, tee_id, play_date)
  values ('70000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971', '21000000-0000-0000-0000-00000000f971', '2026-12-15');
insert into public.casual_round_players (id, round_id, player_id, position)
  values ('71000000-0000-0000-0000-00000000f971', '70000000-0000-0000-0000-00000000f971', '10000000-0000-0000-0000-00000000f971', 1);
insert into public.casual_scores (round_player_id, hole, gross, writer) values ('71000000-0000-0000-0000-00000000f971', 1, 5, 'player:a');
update public.casual_scores set putts = 2 where round_player_id = '71000000-0000-0000-0000-00000000f971' and hole = 1;
select is((select revision from public.casual_scores where round_player_id = '71000000-0000-0000-0000-00000000f971' and hole = 1), 1::bigint,
  'everyday round: a stats-only save keeps the score revision');
update public.casual_scores set gross = 4, writer = 'player:b' where round_player_id = '71000000-0000-0000-0000-00000000f971' and hole = 1;
select is((select revision from public.casual_scores where round_player_id = '71000000-0000-0000-0000-00000000f971' and hole = 1), 2::bigint,
  'everyday round: a score change raises it');

select * from finish();
rollback;

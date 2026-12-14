-- Phones for notifications and each player's notification switches (0096, store apps step 1).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000096a1', 'authenticated', 'authenticated', 'pd-a@example.test'),
  ('00000000-0000-0000-0000-0000000096b1', 'authenticated', 'authenticated', 'pd-b@example.test');
insert into public.players (id, user_id, name, email) values
  ('10000000-0000-0000-0000-0000000096a1', '00000000-0000-0000-0000-0000000096a1', 'PD A', 'pd-a@example.test'),
  ('10000000-0000-0000-0000-0000000096b1', '00000000-0000-0000-0000-0000000096b1', 'PD B', 'pd-b@example.test');
insert into public.push_devices (player_id, token, platform) values
  ('10000000-0000-0000-0000-0000000096a1', 'tok-a-phone', 'ios'),
  ('10000000-0000-0000-0000-0000000096a1', 'tok-a-ipad', 'ios'),
  ('10000000-0000-0000-0000-0000000096b1', 'tok-b', 'android');

select ok((select relrowsecurity from pg_class where oid = 'public.push_devices'::regclass), 'push_devices has RLS on');
select throws_ok($$ insert into public.push_devices (player_id, token, platform) values ('10000000-0000-0000-0000-0000000096b1', 'tok-a-phone', 'android') $$, '23505', null, 'a token is stored once');
select throws_ok($$ insert into public.push_devices (player_id, token, platform) values ('10000000-0000-0000-0000-0000000096b1', 'tok-x', 'windows') $$, '23514', null, 'platform is ios or android');
select results_eq(
  $$ select notify_tee, notify_results, notify_chat, notify_follows, email_tee, email_results, app_style_chosen from public.players where email = 'pd-a@example.test' $$,
  $$ values (true, true, true, true, true, true, false) $$,
  'switches start on; no style chosen yet');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000096a1","role":"authenticated"}';
select is((select count(*)::int from public.push_devices), 2, 'a player sees only their own two phones');
select results_eq(
  $$ select notify_tee, notify_results, notify_chat, notify_follows, email_tee, email_results, app_style_chosen from public.players where email = 'pd-a@example.test' $$,
  $$ values (true, true, true, true, true, true, false) $$,
  'a signed-in player can read their own switches');
select lives_ok($$ delete from public.push_devices where token = 'tok-b' $$, 'deleting another player''s phone does nothing');
reset role;
select is((select count(*)::int from public.push_devices where token = 'tok-b'), 1, 'the other player''s phone is still there');

set local role anon;
select throws_ok($$ select count(*) from public.push_devices $$, '42501', null, 'signed-out visitors cannot read phones at all');
reset role;

delete from public.players where id = '10000000-0000-0000-0000-0000000096a1';
select is((select count(*)::int from public.push_devices where token like 'tok-a-%'), 0, 'deleting a player deletes their phones');
select is((select count(*)::int from public.push_devices), 1, 'other phones stay');

select * from finish();
rollback;

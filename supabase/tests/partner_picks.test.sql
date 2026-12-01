-- 0017_partner_picks.sql: a player picks a partner for themselves only, only when allowed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, aud, role, email) values ('00000000-0000-0000-0000-0000000fb001', 'authenticated', 'authenticated', 'pp-me@example.test');
insert into public.players (id, user_id, name, email) values
  ('10000000-0000-0000-0000-0000000fb001', '00000000-0000-0000-0000-0000000fb001', 'PP Me', 'pp-me@example.test'),
  ('10000000-0000-0000-0000-0000000fb002', null, 'PP Two', 'pp-two@example.test'),
  ('10000000-0000-0000-0000-0000000fb003', null, 'PP Three', 'pp-three@example.test');
insert into public.seasons (id, year) values ('20000000-0000-0000-0000-0000000fb001', 2098);
insert into public.events (id, season_id, name, event_type, status, registration_deadline, partner_choice) values
  ('30000000-0000-0000-0000-0000000fb001', '20000000-0000-0000-0000-0000000fb001', 'PP Open', 'regular', 'published', now() + interval '1 day', true),
  ('30000000-0000-0000-0000-0000000fb002', '20000000-0000-0000-0000-0000000fb001', 'PP No picks', 'regular', 'published', now() + interval '1 day', false);
insert into public.registrations (event_id, player_id) values
  ('30000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb001'),
  ('30000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb002'),
  ('30000000-0000-0000-0000-0000000fb002', '10000000-0000-0000-0000-0000000fb001'),
  ('30000000-0000-0000-0000-0000000fb002', '10000000-0000-0000-0000-0000000fb002');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000fb001","role":"authenticated"}';

select lives_ok($$ insert into public.partner_requests (event_id, player_id, partner_id) values
  ('30000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb002') $$, 'a registered player picks a registered partner');
select throws_ok($$ insert into public.partner_requests (event_id, player_id, partner_id) values
  ('30000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb002', '10000000-0000-0000-0000-0000000fb001') $$, '42501', null, 'not for someone else');
select throws_ok($$ update public.partner_requests set partner_id = '10000000-0000-0000-0000-0000000fb003'
  where event_id = '30000000-0000-0000-0000-0000000fb001' $$, '42501', null, 'not a partner who is not registered');
select throws_ok($$ insert into public.partner_requests (event_id, player_id, partner_id) values
  ('30000000-0000-0000-0000-0000000fb002', '10000000-0000-0000-0000-0000000fb001', '10000000-0000-0000-0000-0000000fb002') $$, '42501', null, 'not when the event does not allow picks');
select is((select count(*)::int from public.partner_requests), 1, 'a player sees only their own pick');
select lives_ok($$ delete from public.partner_requests where event_id = '30000000-0000-0000-0000-0000000fb001' $$, 'a player can clear their pick');

select * from finish();
rollback;

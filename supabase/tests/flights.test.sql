-- Flights (0036): players cannot put themselves in a flight; they still sign up normally.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, aud, role, email) values ('00000000-0000-0000-0000-00000000f1a1', 'authenticated', 'authenticated', 'f1-a@example.test');
insert into public.players (id, user_id, name, email, handicap_index, handicap_source, is_commissioner) values
  ('10000000-0000-0000-0000-00000000f1a1', '00000000-0000-0000-0000-00000000f1a1', 'F1 Player', 'f1-a@example.test', 10, 'GHIN', false);
insert into public.seasons (id, year) values ('30000000-0000-0000-0000-00000000f101', 2094);
insert into public.events (id, season_id, name, event_type, format, status, registration_deadline, handicap_mode) values
  ('40000000-0000-0000-0000-00000000f101', '30000000-0000-0000-0000-00000000f101', 'F1 Event', 'regular', 'stroke', 'published', now() + interval '7 days', 'net');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000f1a1","role":"authenticated"}';

select throws_ok($$ insert into public.registrations (event_id, player_id, flight) values ('40000000-0000-0000-0000-00000000f101', '10000000-0000-0000-0000-00000000f1a1', 'A') $$, '42501', null, 'player cannot sign up straight into a flight');
select lives_ok($$ insert into public.registrations (event_id, player_id, status) values ('40000000-0000-0000-0000-00000000f101', '10000000-0000-0000-0000-00000000f1a1', 'registered') $$, 'player still signs up');
select throws_ok($$ update public.registrations set flight = 'A' where event_id = '40000000-0000-0000-0000-00000000f101' $$, '42501', null, 'player cannot change their flight');

select * from finish();
rollback;

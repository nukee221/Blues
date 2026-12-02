-- Season Championship sign-up (0034): players cannot sign themselves up directly; regular events still work.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, aud, role, email) values ('00000000-0000-0000-0000-00000000c4a1', 'authenticated', 'authenticated', 'c4-a@example.test');
insert into public.players (id, user_id, name, email, handicap_index, handicap_source, is_commissioner) values
  ('10000000-0000-0000-0000-00000000c4a1', '00000000-0000-0000-0000-00000000c4a1', 'C4 Player', 'c4-a@example.test', 10, 'GHIN', false);
insert into public.seasons (id, year) values ('30000000-0000-0000-0000-00000000c401', 2097);
insert into public.events (id, season_id, name, event_type, format, status, registration_deadline, handicap_mode) values
  ('40000000-0000-0000-0000-00000000c401', '30000000-0000-0000-0000-00000000c401', 'C4 Championship', 'championship', 'stroke', 'published', now() + interval '7 days', 'net'),
  ('40000000-0000-0000-0000-00000000c402', '30000000-0000-0000-0000-00000000c401', 'C4 Regular', 'regular', 'stroke', 'published', now() + interval '7 days', 'net');
insert into public.registrations (event_id, player_id, status) values ('40000000-0000-0000-0000-00000000c401', '10000000-0000-0000-0000-00000000c4a1', 'withdrawn');
insert into public.events (id, season_id, name, event_type, format, status, registration_deadline, handicap_mode) values
  ('40000000-0000-0000-0000-00000000c403', '30000000-0000-0000-0000-00000000c401', 'C4 Championship 2', 'championship', 'stroke', 'published', now() + interval '7 days', 'net');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000c4a1","role":"authenticated"}';

select throws_ok($$ insert into public.registrations (event_id, player_id) values ('40000000-0000-0000-0000-00000000c403', '10000000-0000-0000-0000-00000000c4a1') $$, '42501', null, 'player cannot sign up for the Championship directly');
update public.registrations set status = 'registered' where event_id = '40000000-0000-0000-0000-00000000c401';
reset role;
select is((select status from public.registrations where event_id = '40000000-0000-0000-0000-00000000c401'), 'withdrawn', 'player cannot switch a Championship sign-up back on directly');
set local role authenticated;
select lives_ok($$ insert into public.registrations (event_id, player_id) values ('40000000-0000-0000-0000-00000000c402', '10000000-0000-0000-0000-00000000c4a1') $$, 'player still signs up for a regular event');

select * from finish();
rollback;

-- 0024_field_limit.sql: a full event puts a player's sign-up on the waitlist; a drop-out (or a higher
-- limit) moves the first waitlisted player up while registration is open; never after it closes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, aud, role, email) values ('00000000-0000-0000-0000-0000000fc001', 'authenticated', 'authenticated', 'fl-me@example.test');
insert into public.players (id, user_id, name, email) values
  ('10000000-0000-0000-0000-0000000fc001', '00000000-0000-0000-0000-0000000fc001', 'FL Me', 'fl-me@example.test'),
  ('10000000-0000-0000-0000-0000000fc002', null, 'FL Two', 'fl-two@example.test'),
  ('10000000-0000-0000-0000-0000000fc003', null, 'FL Three', 'fl-three@example.test');
insert into public.seasons (id, year) values ('20000000-0000-0000-0000-0000000fc001', 2097);
insert into public.events (id, season_id, name, event_type, status, registration_deadline, field_limit) values
  ('30000000-0000-0000-0000-0000000fc001', '20000000-0000-0000-0000-0000000fc001', 'FL Full', 'regular', 'published', now() + interval '1 day', 1),
  ('30000000-0000-0000-0000-0000000fc002', '20000000-0000-0000-0000-0000000fc001', 'FL Raise', 'regular', 'published', now() + interval '1 day', 1),
  ('30000000-0000-0000-0000-0000000fc003', '20000000-0000-0000-0000-0000000fc001', 'FL Closed', 'regular', 'registration_closed', now() - interval '1 day', 1);
insert into public.registrations (event_id, player_id, status) values
  ('30000000-0000-0000-0000-0000000fc001', '10000000-0000-0000-0000-0000000fc002', 'registered'),
  ('30000000-0000-0000-0000-0000000fc002', '10000000-0000-0000-0000-0000000fc002', 'registered'),
  ('30000000-0000-0000-0000-0000000fc002', '10000000-0000-0000-0000-0000000fc003', 'waitlist'),
  ('30000000-0000-0000-0000-0000000fc003', '10000000-0000-0000-0000-0000000fc002', 'registered'),
  ('30000000-0000-0000-0000-0000000fc003', '10000000-0000-0000-0000-0000000fc003', 'waitlist');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000fc001","role":"authenticated"}';
insert into public.registrations (event_id, player_id, status) values ('30000000-0000-0000-0000-0000000fc001', '10000000-0000-0000-0000-0000000fc001', 'registered');
select is((select status from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc001'),
  'waitlist', 'signing up for a full event joins the waitlist');
select lives_ok($$ update public.registrations set status = 'registered'
  where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc001' $$, 'trying to jump in...');
select is((select status from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc001'),
  'waitlist', '...still waitlisted while the event is full');

reset role;
update public.registrations set status = 'withdrawn' where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc002';
select is((select status from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc001'),
  'registered', 'a drop-out moves the first waitlisted player up');
select isnt((select promoted_at from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc001' and player_id = '10000000-0000-0000-0000-0000000fc001'),
  null, 'and marks them as moved up (for the email)');

update public.events set field_limit = 2 where id = '30000000-0000-0000-0000-0000000fc002';
select is((select status from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc002' and player_id = '10000000-0000-0000-0000-0000000fc003'),
  'registered', 'raising the limit moves the waitlist up');

update public.registrations set status = 'withdrawn' where event_id = '30000000-0000-0000-0000-0000000fc003' and player_id = '10000000-0000-0000-0000-0000000fc002';
select is((select status from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc003' and player_id = '10000000-0000-0000-0000-0000000fc003'),
  'waitlist', 'after registration closes nobody moves up on their own');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.registrations (event_id, player_id, status) values ('30000000-0000-0000-0000-0000000fc002', '10000000-0000-0000-0000-0000000fc001', 'registered');
select is((select count(*)::int from public.registrations where event_id = '30000000-0000-0000-0000-0000000fc002' and status = 'registered'),
  3, 'the commissioner (service role / direct) may go over the limit');

select * from finish();
rollback;

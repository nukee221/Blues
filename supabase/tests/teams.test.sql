-- 0016_teams.sql: one team per player per event; clients may read a published event's teams only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, aud, role, email) values ('00000000-0000-0000-0000-0000000ee001', 'authenticated', 'authenticated', 'tm-me@example.test');
insert into public.players (id, user_id, name, email) values
  ('10000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000ee001', 'TM Me', 'tm-me@example.test'),
  ('10000000-0000-0000-0000-0000000ee002', null, 'TM Two', 'tm-two@example.test');
insert into public.seasons (id, year) values ('20000000-0000-0000-0000-0000000ee001', 2099);
insert into public.events (id, season_id, name, event_type, status) values
  ('30000000-0000-0000-0000-0000000ee001', '20000000-0000-0000-0000-0000000ee001', 'TM Live', 'regular', 'published'),
  ('30000000-0000-0000-0000-0000000ee002', '20000000-0000-0000-0000-0000000ee001', 'TM Draft', 'regular', 'draft');
insert into public.teams (id, event_id, name) values
  ('40000000-0000-0000-0000-0000000ee001', '30000000-0000-0000-0000-0000000ee001', 'Live team'),
  ('40000000-0000-0000-0000-0000000ee002', '30000000-0000-0000-0000-0000000ee002', 'Draft team'),
  ('40000000-0000-0000-0000-0000000ee003', '30000000-0000-0000-0000-0000000ee001', 'Other team');
insert into public.team_members (team_id, event_id, player_id) values
  ('40000000-0000-0000-0000-0000000ee001', '30000000-0000-0000-0000-0000000ee001', '10000000-0000-0000-0000-0000000ee001');

select throws_ok($$ insert into public.team_members (team_id, event_id, player_id) values
  ('40000000-0000-0000-0000-0000000ee003', '30000000-0000-0000-0000-0000000ee001', '10000000-0000-0000-0000-0000000ee001') $$,
  '23505', null, 'a player is on one team per event');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000ee001","role":"authenticated"}';
select is((select count(*)::int from public.teams where event_id = '30000000-0000-0000-0000-0000000ee001'), 2, 'teams of a published event are readable');
select is((select count(*)::int from public.teams where event_id = '30000000-0000-0000-0000-0000000ee002'), 0, 'teams of a draft are hidden');
select throws_ok($$ insert into public.teams (event_id, name) values ('30000000-0000-0000-0000-0000000ee001', 'Hack') $$, '42501', null, 'clients cannot create teams');
select throws_ok($$ delete from public.team_members $$, '42501', null, 'clients cannot change team members');

select * from finish();
rollback;

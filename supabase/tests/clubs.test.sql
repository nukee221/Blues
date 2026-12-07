begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select is((select count(*)::int from public.clubs where is_tour), 1, 'the tour is a club');
select is(
  (select count(*)::int from public.club_members m join public.clubs c on c.id = m.club_id where c.is_tour and m.status = 'active'),
  (select count(*)::int from public.players where on_tour),
  'everyone on the roster is an active member of the tour club');

insert into public.players (name, email, on_tour) values ('Solo Golfer', 'solo@example.test', false);
select is((select count(*)::int from public.club_members m join public.players p on p.id = m.player_id where p.email = 'solo@example.test'), 0, 'a self sign-up is on no club');

insert into public.club_members (club_id, player_id, status)
  select c.id, p.id, 'invited' from public.clubs c, public.players p where c.is_tour and p.email = 'solo@example.test';
select is((select on_tour from public.players where email = 'solo@example.test'), false, 'an invite does not put them on the tour');

update public.club_members set status = 'active' where player_id = (select id from public.players where email = 'solo@example.test');
select is((select on_tour from public.players where email = 'solo@example.test'), true, 'joining the tour club puts them on the roster');

update public.players set on_tour = false where email = 'solo@example.test';
select is((select count(*)::int from public.club_members m join public.players p on p.id = m.player_id where p.email = 'solo@example.test'), 0, 'taking them off the roster takes them off the tour club');

select * from finish();
rollback;

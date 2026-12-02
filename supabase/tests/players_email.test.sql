-- Players without an email (0039): many players may have none; a commissioner must have one; emails stay unique.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select lives_ok($$ insert into public.players (name) values ('No Email One'), ('No Email Two') $$, 'two players without an email');
select throws_ok($$ insert into public.players (name, is_commissioner) values ('Boss', true) $$, '23514', null, 'a commissioner needs an email');
select lives_ok($$ update public.players set email = 'one@example.test' where name = 'No Email One' $$, 'an email added later to the same player');
select throws_ok($$ update public.players set email = 'one@example.test' where name = 'No Email Two' $$, '23505', null, 'emails stay unique');

select * from finish();
rollback;

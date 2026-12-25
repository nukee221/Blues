-- Follow a live round by link (0121): only server code can read or write the links. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select has_table('public', 'round_links', 'the table is there');
select is((select relrowsecurity from pg_class where oid = 'public.round_links'::regclass), true, 'row security is on');
select is((select count(*)::int from pg_policies where tablename = 'round_links'), 0, 'no policy lets anyone in');

set local role authenticated;
select throws_ok($$ select token from public.round_links $$, '42501', null, 'player cannot read links');
select throws_ok($$ insert into public.round_links (round_id, token) values (gen_random_uuid(), 'abcdefghijklmnopqrstuvwx') $$, '42501', null, 'player cannot make a link directly');
select throws_ok($$ delete from public.round_links $$, '42501', null, 'player cannot delete links directly');
reset role;
set local role anon;
select throws_ok($$ select token from public.round_links $$, '42501', null, 'visitor cannot read links');
reset role;
select throws_ok($$ insert into public.round_links (round_id, token) values (gen_random_uuid(), 'short') $$, '23514', null, 'a short token is refused');

select * from finish();
rollback;

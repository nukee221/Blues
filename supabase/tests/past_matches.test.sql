-- Imported match play (0044): a match's winner is one of its two players; a halved match has none; players cannot write.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.events (id, season_id, name, event_type, format, status, source)
  select '00000000-0000-0000-0000-00000000b001', id, 'Old match play', 'regular', 'match_play', 'final', 'squabbit' from public.seasons limit 1;
create temp table pp as select (array_agg(id order by email))[1] as a, (array_agg(id order by email))[2] as b, (array_agg(id order by email))[3] as c from public.players where email like 'player%@example.test';

select lives_ok($$ insert into public.match_results (event_id, round_number, player_a, player_b, winner) select '00000000-0000-0000-0000-00000000b001', 1, a, b, a from pp $$, 'a match with a winner');
select throws_ok($$ insert into public.match_results (event_id, round_number, player_a, player_b, winner) select '00000000-0000-0000-0000-00000000b001', 1, a, b, c from pp $$, '23514', null, 'the winner is one of the two players');
select throws_ok($$ insert into public.match_results (event_id, round_number, player_a, player_b, winner, halved) select '00000000-0000-0000-0000-00000000b001', 1, a, b, a, true from pp $$, '23514', null, 'a halved match has no winner');
select ok(not has_table_privilege('authenticated', 'public.match_results', 'insert'), 'players cannot write matches');

select * from finish();
rollback;

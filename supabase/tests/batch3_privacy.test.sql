-- Batch 3 tables (Ryder Cup, chat, follows, TV link): players read only what they should and write
-- nothing directly (every write goes through a server action). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-00000000b3a1', 'authenticated', 'authenticated', 'b3-a@example.test'),
  ('00000000-0000-0000-0000-00000000b3b2', 'authenticated', 'authenticated', 'b3-b@example.test');
insert into public.players (id, user_id, name, email, handicap_index, handicap_source, is_commissioner) values
  ('10000000-0000-0000-0000-00000000b3a1', '00000000-0000-0000-0000-00000000b3a1', 'B3 Player A', 'b3-a@example.test', 10, 'GHIN', false),
  ('10000000-0000-0000-0000-00000000b3b2', '00000000-0000-0000-0000-00000000b3b2', 'B3 Player B', 'b3-b@example.test', 12, 'GHIN', false);
insert into public.seasons (id, year) values ('30000000-0000-0000-0000-00000000b301', 2098);
insert into public.events (id, season_id, name, event_type, format, status, handicap_mode) values
  ('40000000-0000-0000-0000-00000000b301', '30000000-0000-0000-0000-00000000b301', 'B3 Event', 'regular', 'stroke', 'published', 'gross');
insert into public.tv_links (event_id, token) values ('40000000-0000-0000-0000-00000000b301', 'b3SecretTvToken_abcdefgh');
insert into public.chat_messages (id, author_id, kind, body) values
  ('70000000-0000-0000-0000-00000000b301', '10000000-0000-0000-0000-00000000b3b2', 'user', 'hello all');
insert into public.chat_messages (id, kind, body, for_player_id) values
  ('70000000-0000-0000-0000-00000000b302', 'follow', 'note for A', '10000000-0000-0000-0000-00000000b3a1'),
  ('70000000-0000-0000-0000-00000000b303', 'follow', 'note for B', '10000000-0000-0000-0000-00000000b3b2');
insert into public.chat_messages (id, author_id, kind, body, deleted_at) values
  ('70000000-0000-0000-0000-00000000b304', '10000000-0000-0000-0000-00000000b3b2', 'user', 'gone', now());

-- Signed-in player A.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000b3a1","role":"authenticated"}';

select throws_ok($$ select token from public.tv_links $$, '42501', null, 'player cannot read TV link tokens');
select is((select count(*)::int from public.chat_messages where id = '70000000-0000-0000-0000-00000000b301'), 1, 'player reads a public chat message');
select is((select count(*)::int from public.chat_messages where id = '70000000-0000-0000-0000-00000000b302'), 1, 'player reads their own private note');
select is((select count(*)::int from public.chat_messages where id = '70000000-0000-0000-0000-00000000b303'), 0, 'player cannot read someone else''s private note');
select is((select count(*)::int from public.chat_messages where id = '70000000-0000-0000-0000-00000000b304'), 0, 'player cannot read a deleted message');
select throws_ok($$ insert into public.chat_messages (author_id, kind, body) values ('10000000-0000-0000-0000-00000000b3b2', 'user', 'fake') $$, '42501', null, 'player cannot post directly (or as someone else)');
select throws_ok($$ update public.chat_messages set deleted_at = now() $$, '42501', null, 'player cannot delete messages directly');
select throws_ok($$ insert into public.chat_reactions (message_id, player_id, emoji) values ('70000000-0000-0000-0000-00000000b301', '10000000-0000-0000-0000-00000000b3b2', '👍') $$, '42501', null, 'player cannot react directly');
select throws_ok($$ select * from public.chat_reads $$, '42501', null, 'player cannot read who has opened the chat');
select throws_ok($$ insert into public.follows (follower_id, followee_id) values ('10000000-0000-0000-0000-00000000b3b2', '10000000-0000-0000-0000-00000000b3a1') $$, '42501', null, 'player cannot add follows directly');
select throws_ok($$ insert into public.ryder_picks (event_id, player_id, team, pick_no) values ('40000000-0000-0000-0000-00000000b301', '10000000-0000-0000-0000-00000000b3a1', 'red', 1) $$, '42501', null, 'player cannot make draft picks directly');

select throws_ok($$ select * from public.ctp_marks $$, '42501', null, 'player cannot read or change closest-to-the-pin marks directly');

select throws_ok($$ update public.site_settings set public_watch = true $$, '42501', null, 'player cannot switch the spectator pages');

select throws_ok($$ select email from public.spectators $$, '42501', null, 'player cannot read spectator emails');
select throws_ok($$ insert into public.spectator_follows (spectator_id, player_id) values (gen_random_uuid(), '10000000-0000-0000-0000-00000000b3a1') $$, '42501', null, 'player cannot write spectator follows');

-- Not signed in.
reset role;
set local role anon;
select throws_ok($$ select token from public.tv_links $$, '42501', null, 'anonymous visitor cannot read TV link tokens');

select * from finish();
rollback;

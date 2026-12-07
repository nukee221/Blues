-- Apple style (Stephen, 2026-12-07): a fourth app style, like an iPhone app in iPhone blue, light by day and dark when
-- the phone is. Each person picks it on Me, like the other three; nobody is moved to it.
alter table public.players drop constraint players_app_style_check;
alter table public.players add constraint players_app_style_check check (app_style in ('retro', 'classic', 'dark', 'apple'));

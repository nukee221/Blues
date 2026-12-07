-- App styles (Batch 7 step 3): each person picks how the app looks. Retro sports game (the poster look), classic
-- country club, or dark mode. Changed only through a server action (service role).
alter table public.players add column app_style text not null default 'retro' check (app_style in ('retro', 'classic', 'dark'));
grant select (app_style) on public.players to authenticated;

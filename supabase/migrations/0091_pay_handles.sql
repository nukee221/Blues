-- Settle up with Venmo / Cash App (Stephen, 2026-12-10). For Builder.
-- players.venmo: Venmo username without the @ (null = not set).
-- players.cashapp: Cash App $cashtag without the $ (null = not set).
-- The app only builds links that open those apps; no money passes through it. Safe to run more than once.

alter table public.players add column if not exists venmo text;
alter table public.players add column if not exists cashapp text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_venmo_check') then
    alter table public.players add constraint players_venmo_check check (venmo is null or venmo ~ '^[A-Za-z0-9_-]{5,30}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'players_cashapp_check') then
    alter table public.players add constraint players_cashapp_check check (cashapp is null or cashapp ~ '^[A-Za-z][A-Za-z0-9_]{0,19}$');
  end if;
end $$;

-- Spectators (Batch 4 step 4): public "Watch" pages (no sign-in) for live leaderboards, tee sheets and
-- season standings, on only while a commissioner has switched them on. One settings row; read and
-- written through the server (service role) only.
create table public.site_settings (
  id           smallint primary key default 1 check (id = 1),
  public_watch boolean not null default false,
  updated_at   timestamptz not null default now()
);
insert into public.site_settings (id) values (1);
alter table public.site_settings enable row level security;
revoke all on public.site_settings from public, anon, authenticated;
grant all on public.site_settings to service_role;

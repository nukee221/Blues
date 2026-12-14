-- Builder, please run on live (store apps step 1, Stephen 2026-12-14).
-- Phones that get notifications, and each player's notification and email switches.

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index push_devices_player_idx on public.push_devices (player_id);

alter table public.push_devices enable row level security;
-- The server writes rows (service role). A player can see and remove only their own phones; signed-out visitors nothing.
revoke all on public.push_devices from anon, authenticated;
grant select, delete on public.push_devices to authenticated;
create policy push_devices_select_own on public.push_devices for select to authenticated using (player_id = public.current_player_id());
create policy push_devices_delete_own on public.push_devices for delete to authenticated using (player_id = public.current_player_id());

-- Notification kinds (Me › Notifications) and "Also email me" for the two kinds that also have emails. All start on.
alter table public.players
  add column notify_tee boolean not null default true,
  add column notify_results boolean not null default true,
  add column notify_chat boolean not null default true,
  add column notify_follows boolean not null default true,
  add column email_tee boolean not null default true,
  add column email_results boolean not null default true,
  -- Whether the player picked an app style themselves (the iPhone app uses Apple style until they do).
  add column app_style_chosen boolean not null default false;

-- Players read their own row through RLS (column grants since 0005), so these columns need the grant too.
grant select (notify_tee, notify_results, notify_chat, notify_follows, email_tee, email_results, app_style_chosen) on public.players to authenticated;

-- Anyone not on the default style picked one already.
update public.players set app_style_chosen = true where app_style <> 'retro';

-- Following players (Batch 3 step 7a): who follows whom. Everyone signed in can see follows (followers are
-- visible, as the commissioner chose); a player adds or removes only their own (server actions, service role).
create table public.follows (
  follower_id  uuid not null references public.players (id) on delete cascade,
  followee_id  uuid not null references public.players (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id);
alter table public.follows enable row level security;
revoke all on public.follows from public, anon, authenticated;
grant select on public.follows to authenticated;
grant all on public.follows to service_role;
create policy follows_select on public.follows for select to authenticated using (true);

-- Ryder Cup lineups (Batch 3 step 3): one row per tee time (slot 1, 2, …). The first-pick team sends its
-- pair (first_a, first_b); the other team answers (second_a plays the singles against first_a, second_b
-- against first_b). Written by the app's server actions (service role) after checking whose turn it is;
-- everyone reads the lineups of a visible event. group_id: the 2 v 2 group made from the tee time.
create table public.ryder_lineups (
  event_id    uuid not null references public.events (id) on delete cascade,
  slot        int not null check (slot between 1 and 20),
  first_a     uuid null references public.players (id) on delete set null,
  first_b     uuid null references public.players (id) on delete set null,
  second_a    uuid null references public.players (id) on delete set null,
  second_b    uuid null references public.players (id) on delete set null,
  group_id    uuid null references public.groups (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (event_id, slot)
);
alter table public.ryder_lineups enable row level security;
revoke all on public.ryder_lineups from public, anon, authenticated;
grant select on public.ryder_lineups to authenticated;
grant all on public.ryder_lineups to service_role;
create policy ryder_lineups_select on public.ryder_lineups for select to authenticated using (public.event_visible(event_id));

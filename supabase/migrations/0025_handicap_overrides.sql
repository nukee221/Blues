-- Per-player handicap override for one event (Batch 2 step 12): the commissioner sets the handicap
-- index a player plays off in this event (with a reason). Tee sheets and match cards lock in this
-- index instead of the player's own; saving or clearing it also updates the player's unsigned cards.
-- Every change is written to audit_log. Commissioner server actions only (service role).
create table public.handicap_overrides (
  event_id        uuid not null references public.events (id) on delete cascade,
  player_id       uuid not null references public.players (id) on delete cascade,
  handicap_index  numeric(4, 1) not null check (handicap_index between -10 and 54),
  reason          text not null check (char_length(reason) between 1 and 200),
  set_by          uuid null references public.players (id) on delete set null,
  updated_at      timestamptz not null default now(),
  primary key (event_id, player_id)
);
alter table public.handicap_overrides enable row level security;
revoke all on public.handicap_overrides from public, anon, authenticated;
grant all on public.handicap_overrides to service_role;

-- Flights (Batch 4 step 3): the commissioner puts each registered player in a flight (A–D) for an event.
-- Each flight gets its own leaderboard (filter); season points still come from the overall finish.
-- Readable with the registration (the field list); only the commissioner (service role) sets it:
-- players' own inserts are limited to the columns they need, so they cannot pick their flight.
alter table public.registrations
  add column flight text null check (flight in ('A', 'B', 'C', 'D'));

revoke insert on public.registrations from authenticated;
grant insert (event_id, player_id, status) on public.registrations to authenticated;

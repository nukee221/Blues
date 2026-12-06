-- Pace by player (Admin): when each group finished its round, for groups with a tee time.
-- A score's time is the earlier of when the phone entered it and when it first reached the server, so a
-- later correction (which only changes client_ts on the same row) does not move the finish.
-- Server-only: the commissioner page calls it with the service role.
create or replace function public.group_finish_times(since date)
returns table (group_id uuid, holes int, finished_at timestamptz)
language sql stable
set search_path = public
as $$
  select g.id, count(distinct s.hole)::int, max(least(coalesce(s.client_ts, s.created_at), s.created_at))
  from public.groups g
  join public.rounds r on r.id = g.round_id
  join public.scores s on s.group_id = g.id
  where g.tee_time is not null and s.gross is not null and coalesce(g.play_date, r.play_date) >= since
  group by g.id
$$;

revoke execute on function public.group_finish_times(date) from public, anon, authenticated;

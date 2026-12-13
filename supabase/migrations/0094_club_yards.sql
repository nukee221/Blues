-- Club suggestions (Stephen, 2026-12-13): how far a player usually hits each club. For Builder.
-- players.club_yards: {"7i": 150, "D": 230, ...} (null = not set; the app guesses from the handicap index and says so).
-- Only the player and the app read it (no grant to other players). Changes no rows. Safe to run more than once.

alter table public.players add column if not exists club_yards jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_club_yards_check') then
    alter table public.players add constraint players_club_yards_check check (club_yards is null or jsonb_typeof(club_yards) = 'object');
  end if;
end $$;

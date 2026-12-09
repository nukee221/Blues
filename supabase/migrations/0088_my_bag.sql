-- My bag + club off the tee (Terry's list from the Cherokee round, 2026-12-08). For Builder.
-- players.bag: the clubs a player carries (null = not set; the app shows a typical 14-club bag).
-- casual_scores.tee_club: the club off the tee on that hole (everyday rounds, the player's own stats).
-- Safe to run more than once. Changes no existing rows.

alter table public.players add column if not exists bag text[];
alter table public.casual_scores add column if not exists tee_club text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_bag_check') then
    alter table public.players add constraint players_bag_check check (
      bag is null or (cardinality(bag) <= 23 and bag <@ array['D','3W','5W','7W','9W','2H','3H','4H','5H','6H','2i','3i','4i','5i','6i','7i','8i','9i','PW','GW','SW','LW','Pu']::text[])
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'casual_scores_tee_club_check') then
    alter table public.casual_scores add constraint casual_scores_tee_club_check check (
      tee_club is null or tee_club = any (array['D','3W','5W','7W','9W','2H','3H','4H','5H','6H','2i','3i','4i','5i','6i','7i','8i','9i','PW','GW','SW','LW','Pu']::text[])
    );
  end if;
end $$;

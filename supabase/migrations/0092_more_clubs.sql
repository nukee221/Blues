-- More clubs for My bag (Stephen, 2026-12-10): mini driver, 4 wood, 7 hybrid and chipper. For Builder.
-- Widens the two club checks from 0088 (players.bag and casual_scores.tee_club). Changes no rows.
-- Safe to run more than once.

alter table public.players drop constraint if exists players_bag_check;
alter table public.players add constraint players_bag_check check (
  bag is null or (cardinality(bag) <= 27 and bag <@ array['D','MD','3W','4W','5W','7W','9W','2H','3H','4H','5H','6H','7H','2i','3i','4i','5i','6i','7i','8i','9i','PW','GW','SW','LW','Ch','Pu']::text[])
);

alter table public.casual_scores drop constraint if exists casual_scores_tee_club_check;
alter table public.casual_scores add constraint casual_scores_tee_club_check check (
  tee_club is null or tee_club = any (array['D','MD','3W','4W','5W','7W','9W','2H','3H','4H','5H','6H','7H','2i','3i','4i','5i','6i','7i','8i','9i','PW','GW','SW','LW','Ch','Pu']::text[])
);

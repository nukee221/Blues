-- Team match play (Batch 2 step 8): a match-play event between the event's saved teams, with no
-- play-in; the bracket is drawn from the teams. The value is how a hole is played (chosen per event):
-- 'best_ball' (four-ball), 'scramble' or 'alt_shot'. Null = individual match play.
-- Season points use events.team_points ('average' | 'full') like the other team formats.
alter table public.events
  add column team_match text null check (team_match in ('best_ball', 'scramble', 'alt_shot'));

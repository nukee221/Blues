-- Stats (Batch 6 step 6): each player's own stats per hole in everyday rounds, beside the score. All optional.
--   putts; fairway (par 4s and 5s): hit, left or right; penalty strokes; sand: in a greenside bunker;
--   up_down: missed the green and still got down in two. Greens in regulation are worked out (score − putts ≤ par − 2).
alter table public.casual_scores
  add column putts     int check (putts between 0 and 10),
  add column fairway   text check (fairway in ('hit', 'left', 'right')),
  add column penalties int check (penalties between 0 and 10),
  add column sand      boolean,
  add column up_down   boolean;

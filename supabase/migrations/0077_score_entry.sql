-- Better score entry (Batch 7 step 6). Everyday-round hole stats, all optional:
--   fairway misses short and long too; green: hit or the side it was missed; penalty_types: one entry per penalty
--   (out of bounds, water, unplayable, lost ball, other); fairway_bunker (sand = greenside bunker as before);
--   first_putt and made_putt: lengths in feet.
-- casual_rounds.practice: counts for stats only (not the handicap, trophies or the feed).
-- players.score_entry: how much each player taps on the card, 'simple' (score and putts) or 'full'.
alter table public.casual_scores drop constraint casual_scores_fairway_check;
alter table public.casual_scores
  add constraint casual_scores_fairway_check check (fairway in ('hit', 'left', 'right', 'short', 'long')),
  add column green          text check (green in ('hit', 'left', 'right', 'short', 'long')),
  add column penalty_types  text[] check (cardinality(penalty_types) <= 10 and penalty_types <@ array['ob', 'water', 'unplayable', 'lost', 'other']::text[]),
  add column fairway_bunker boolean,
  add column first_putt     int check (first_putt between 0 and 300),
  add column made_putt      int check (made_putt between 0 and 300);
alter table public.casual_rounds add column practice boolean not null default false;
alter table public.players add column score_entry text not null default 'full' check (score_entry in ('simple', 'full'));

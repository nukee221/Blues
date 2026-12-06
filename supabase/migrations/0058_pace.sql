-- 0058_pace.sql — live pace of play (Batch 5 step 5).
--
--   * events.pace_minutes: the target time for 18 holes (default 4 h 15 min). Each group is expected to finish a
--     hole every pace_minutes ÷ 18 from its tee time; the pace page compares that with when each hole's scores
--     came in. Shown to signed-in players; the commissioner sets it on the pace page.
alter table public.events
  add column pace_minutes int not null default 255 check (pace_minutes between 120 and 420);

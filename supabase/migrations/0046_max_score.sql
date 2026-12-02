-- 0046_max_score.sql — a maximum score per hole, set per event by the commissioner.
--
--   * events.max_score_kind: null = no maximum; 'fixed' = a number (e.g. 10); 'gross' = par + N (double bogey = 2,
--     triple = 3, quad = 4 …); 'net' = par + N + the player's handicap strokes on the hole (net double bogey …).
--   * events.max_score_value: the number (fixed: 3–20) or N over par (1–10).
-- The phone scorecard and the commissioner's score sheet do not let a score above the maximum be entered.

alter table public.events
  add column max_score_kind text null check (max_score_kind in ('fixed', 'gross', 'net')),
  add column max_score_value int null check (max_score_value between 1 and 20),
  add constraint events_max_score_check check ((max_score_kind is null) = (max_score_value is null));

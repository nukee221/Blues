-- Stableford scoring (Batch 2 step 2): a stroke-format event can be scored by Stableford points
-- instead of strokes. The points table is per event (null = the tour's default 8/6/4/2/1/0/0).
alter table public.events
  add column scoring text not null default 'strokes' check (scoring in ('strokes', 'stableford')),
  add column stableford_points jsonb null;

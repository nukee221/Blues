-- Past-season import (Batch 4 step 6): events loaded from another app's export are marked with where they came
-- from, so they can be told apart (and an import removed and done again). Null = made in this app.
alter table public.events
  add column source text null check (source in ('squabbit', 'sheet'));

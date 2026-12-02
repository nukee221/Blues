-- Real-world changes (Batch 4 step 7a): postpone or move a round (a new date, or the date to be announced = no date),
-- change its course, move its tee times, cancel a round or the whole event (and undo it), and a notice banner on the
-- event page. A cancelled round keeps whatever was played but no longer counts. Who changed what is in audit_log.
alter table public.rounds
  add column cancelled_at timestamptz null,
  add column change_note text null check (char_length(change_note) <= 200);
alter table public.events
  add column cancelled_at timestamptz null,
  add column cancel_reason text null check (char_length(cancel_reason) <= 200),
  add column notice text null check (char_length(notice) <= 300),
  add column notice_at timestamptz null;

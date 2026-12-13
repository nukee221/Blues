-- Course library review (Stephen, 2026-12-13): each part's list fills in a few days early and waits for the
-- commissioner's OK before any lookups. He can remove closed courses, driving ranges and duplicates first.
--   * held: on the list, waiting for the commissioner to tap Start.
--   * removed: taken off the list by the commissioner; never looked up.
alter table public.course_library drop constraint if exists course_library_status_check;
alter table public.course_library add constraint course_library_status_check
  check (status in ('held', 'removed', 'queued', 'added', 'linked', 'no_match', 'incomplete', 'closed', 'error'));

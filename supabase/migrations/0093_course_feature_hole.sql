-- Outlines remember their hole (GPS plan steps 3–4, Stephen, 2026-12-13). For Builder.
-- course_features.hole: null = matched to a hole when a card is shown (as before); 1–18 = the commissioner chose this
-- green for that hole on the Course map; 0 = "not a hole's green" (a practice green), never used for a hole.
-- Traced outlines are saved with source 'admin' (already allowed by 0078); re-importing from OpenStreetMap only
-- replaces source 'osm' rows, so traces stay. Changes no rows. Safe to run more than once.

alter table public.course_features add column if not exists hole int;
alter table public.course_features drop constraint if exists course_features_hole_check;
alter table public.course_features add constraint course_features_hole_check check (hole is null or hole between 0 and 18);

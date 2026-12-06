-- 0057_member_guest_formats.sql — member/guest hole formats (Batch 5 step 4b).
--
--   * events.mg_format gains 'shamble' (each player finishes their own ball after the chosen drive: scored like
--     four-ball, the team's better net ball wins the hole).
--   * 'scramble' and 'alt_shot' are now in use: one score per team on the card (held on the team's first player's
--     row, as in team match play), played off a team handicap (events.team_hcp_method / pct, else the format's
--     default: scramble 35% low + 15% high, alternate shot 50% of the two added). Strokes in a match: the
--     difference between the two team handicaps.

alter table public.events drop constraint if exists events_mg_format_check;
alter table public.events add constraint events_mg_format_check check (mg_format in ('four_ball', 'shamble', 'scramble', 'alt_shot'));

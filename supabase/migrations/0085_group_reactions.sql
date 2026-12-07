-- Other groups, for every game and tour events (Stephen, 2026-12-07; follows 0084). Reactions now reach any group
-- out at the same course the same day: an everyday round playing any game (round_id), or a group in the same tour
-- round (group_id). A tour scorecard is opened with a group code, not an account: the sender is the group
-- (from_group, with its players' names in from_label); from_player is set when known.
alter table public.round_reactions alter column round_id drop not null;
alter table public.round_reactions alter column from_player drop not null;
alter table public.round_reactions add column group_id uuid references public.groups (id) on delete cascade;
alter table public.round_reactions add column from_group uuid references public.groups (id) on delete set null;
alter table public.round_reactions add column from_label text check (from_label is null or char_length(from_label) <= 120);
alter table public.round_reactions add constraint round_reactions_one_target check ((round_id is null) <> (group_id is null));
alter table public.round_reactions add constraint round_reactions_sender check (from_player is not null or from_group is not null);
create index round_reactions_group_idx on public.round_reactions (group_id, created_at);
create index round_reactions_from_group_idx on public.round_reactions (from_group, created_at);
-- 0084's from_round link had no index (the database's performance checker noted it).
create index round_reactions_from_round_idx on public.round_reactions (from_round);

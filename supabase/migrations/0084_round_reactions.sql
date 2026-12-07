-- Wolf across groups (Stephen, 2026-12-07): when several groups play wolf at the same course on the same day and
-- share a club or the tour, each group sees the others' wolf points and their last hole, and can send them a
-- reaction: an emoji, a ready-made needle, or a short message (60 characters). The group that gets it sees a
-- pop-up on its scorecard, a list under its wolf game, and the reactions travel with the round in the feed.
--   round_id:   the group that got it.   from_round: the sender's group (kept as null if that round is deleted).
--   hole:       the getting group's latest scored hole when it was sent.
-- Service role only (server actions check the groups are linked).
create table public.round_reactions (
  id          uuid primary key default gen_random_uuid(),
  round_id    uuid not null references public.casual_rounds (id) on delete cascade,
  from_round  uuid references public.casual_rounds (id) on delete set null,
  from_player uuid not null references public.players (id) on delete cascade,
  hole        int check (hole between 1 and 18),
  emoji       text check (emoji in ('🔥', '👏', '😂', '🐺', '💸')),
  body        text check (body is null or char_length(btrim(body)) between 1 and 60),
  created_at  timestamptz not null default now(),
  check ((emoji is null) <> (body is null))
);
create index round_reactions_round_idx on public.round_reactions (round_id, created_at);
create index round_reactions_sender_idx on public.round_reactions (from_player, created_at);

alter table public.round_reactions enable row level security;
revoke all on public.round_reactions from public, anon, authenticated;
grant all on public.round_reactions to service_role;

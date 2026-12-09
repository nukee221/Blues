-- Each player's own tee in an everyday round (Stephen, 2026-12-09). For Builder.
-- casual_round_players.tee_id: the tee that player plays from; null = the round's tee (every existing row).
-- Safe to run more than once. Changes no existing rows.

alter table public.casual_round_players add column if not exists tee_id uuid references public.tees(id) on delete restrict;
create index if not exists casual_round_players_tee_id_idx on public.casual_round_players(tee_id) where tee_id is not null;

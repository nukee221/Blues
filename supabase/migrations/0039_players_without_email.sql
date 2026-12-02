-- Players without an email (Batch 4 step 5): past-season players the commissioner adds by name only
-- (handicap optional) so their results and points belong to them. They cannot sign in or get emails
-- until a commissioner adds their email to the same player (unique emails still; many may have none).
-- A commissioner must have an email (they sign in).
alter table public.players alter column email drop not null;
alter table public.players add constraint players_commissioner_email check (not is_commissioner or email is not null);

-- 0051_signature_ink.sql — sign the scorecard with your finger (commissioners 2026-12-06: PIN, then signature).
--   * signatures.ink: the handwritten signature as drawing strokes ("M12,40L13,41…", points in a 600×200 box).
--     Null for a commissioner signing for a player, and for cards signed before this change.
-- Written by the server (service role) right after the PIN check signs the card; shown on the signed card.
alter table public.signatures
  add column ink text null check (ink is null or (char_length(ink) <= 20000 and ink ~ '^([ML][0-9]{1,3},[0-9]{1,3})+$'));

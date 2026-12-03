-- 0049_skins.sql — skins side game (Batch 5 step 1).
--
--   * events.skins_mode: 'off' (default), 'gross', 'net' or 'both' (two separate games, each with its own pot).
--   * events.skins_carry: a tied hole's skin carries to the next hole (true) or nobody wins it (false).
--   * events.skins_buy_in_cents: buy-in per player, per game, per round (0 = no money shown).
--   * registrations.in_skins: the player is in the skins. Players opt in themselves while sign-up is open; the
--     commissioner can add or remove anyone until the event is final. Written through the server (service role).
-- Skins are worked out from the round's scores when shown; nothing else is stored. Money is paid outside the app.

alter table public.events
  add column skins_mode text not null default 'off' check (skins_mode in ('off', 'gross', 'net', 'both')),
  add column skins_carry boolean not null default true,
  add column skins_buy_in_cents int not null default 0 check (skins_buy_in_cents between 0 and 100000);

alter table public.registrations
  add column in_skins boolean not null default false;

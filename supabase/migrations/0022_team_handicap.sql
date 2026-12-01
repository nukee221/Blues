-- Scramble and alternate-shot team match play (Batch 2 step 8c): one score per team on the match
-- card, played off a team handicap. The commissioner picks the method per event and may change the
-- percentages: 'low_high' (pct1 % of the lower + pct2 % of the higher), 'average' (× pct1 %),
-- 'combined' (sum × pct1 %) or 'gross'. Null = the format's default (scramble 35/15 low_high,
-- alternate shot 50% combined). Strokes between teams follow events.match_strokes.
alter table public.events
  add column team_hcp_method text null check (team_hcp_method in ('low_high', 'average', 'combined', 'gross')),
  add column team_hcp_pct1 int null check (team_hcp_pct1 between 0 and 100),
  add column team_hcp_pct2 int null check (team_hcp_pct2 between 0 and 100);

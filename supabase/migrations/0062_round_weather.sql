-- Weather (Batch 6 step 5): the weather each round was played in, saved once after it is played (National Weather
-- Service observations from the station nearest the course, Open-Meteo as backup). Forecasts are not stored.
-- { tempF, windMph, gustMph, windDir, rainIn, summary, source, from, to }; null until saved.
alter table public.rounds add column weather jsonb;
alter table public.casual_rounds add column weather jsonb;

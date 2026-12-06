import { describe, expect, it } from 'vitest';
import nwsHourly from './fixtures/nwsHourly.json';
import nwsObs from './fixtures/nwsObservations.json';
import { compass, forecastText, parseNwsHourly, parseOpenMeteoHourly, parseWind, playedFromNws, playedFromOpenMeteo, playedText, summarize, weatherCodeText } from '@/lib/weather';

describe('weather', () => {
  it('reads the NWS hourly forecast', () => {
    const hs = parseNwsHourly(nwsHourly);
    expect(hs).toHaveLength(6);
    expect(hs[0]).toEqual({ time: '2026-12-06T22:00:00.000Z', tempF: 69, rainPct: 89, windMph: 15, windDir: 'SSW', summary: 'Showers And Thunderstorms' });
  });
  it('wind words and directions', () => {
    expect(parseWind('10 to 15 mph')).toBe(15);
    expect(parseWind('')).toBe(0);
    expect(compass(0)).toBe('N');
    expect(compass(270)).toBe('W');
    expect(compass(355)).toBe('N');
    expect(compass(null)).toBeNull();
    expect(weatherCodeText(61)).toBe('Rain');
  });
  it('reads Open-Meteo hours (GMT)', () => {
    const hs = parseOpenMeteoHourly({ hourly: { time: ['2026-12-06T15:00'], temperature_2m: [61.2], precipitation_probability: [10], wind_speed_10m: [7.4], wind_direction_10m: [180], weather_code: [2] } });
    expect(hs).toEqual([{ time: '2026-12-06T15:00:00.000Z', tempF: 61.2, rainPct: 10, windMph: 7.4, windDir: 'S', summary: 'Partly Cloudy' }]);
  });
  it('summarizes the hours of a round', () => {
    const hs = parseNwsHourly(nwsHourly);
    const f = summarize(hs, Date.parse('2026-12-06T22:00:00Z'), Date.parse('2026-12-07T01:00:00Z'))!;
    expect(f.tempHigh).toBe(69);
    expect(f.rainPct).toBeGreaterThan(0);
    expect(forecastText({ tempLow: 65, tempHigh: 72, rainPct: 20, windMph: 12, windDir: 'SSW', summary: 'Partly Sunny' })).toBe('65–72°F · 20% rain · Wind 12 mph SSW · Partly Sunny');
    expect(summarize(hs, Date.parse('2027-01-01T00:00:00Z'), Date.parse('2027-01-01T05:00:00Z'))).toBeNull();
  });
  it('the weather a round was played in, from NWS observations', () => {
    const w = playedFromNws(nwsObs, '2026-12-05T15:00:00Z', '2026-12-05T20:00:00Z')!;
    expect(w.tempF).toBe(75); // 21–26 °C
    expect(w.windMph).toBe(7);
    expect(w.windDir).toBe('W');
    expect(w.summary).toBe('Mostly Clear'); // 2 each with Partly Cloudy: the latest wins
    expect(playedText({ ...w, gustMph: 18 })).toBe('75°F · Wind 7 mph W, gusts 18 · Mostly Clear');
    expect(playedFromNws(nwsObs, '2027-01-01T00:00:00Z', '2027-01-01T05:00:00Z')).toBeNull();
  });
  it('the weather a round was played in, from Open-Meteo', () => {
    const w = playedFromOpenMeteo({ hourly: { time: ['2026-12-05T15:00', '2026-12-05T16:00', '2026-12-05T22:00'], temperature_2m: [60, 64, 50], precipitation: [0.1, 0.05, 1], wind_speed_10m: [8, 10, 30], wind_gusts_10m: [15, 20, 40], wind_direction_10m: [200, 200, 0], weather_code: [61, 61, 0] } }, '2026-12-05T15:00:00Z', '2026-12-05T17:00:00Z')!;
    expect(w).toMatchObject({ tempF: 62, windMph: 9, gustMph: 20, windDir: 'SSW', rainIn: 0.15, summary: 'Rain', source: 'open-meteo' });
    expect(playedText(w)).toBe('62°F · Wind 9 mph SSW, gusts 20 · 0.15 in rain · Rain');
  });
});

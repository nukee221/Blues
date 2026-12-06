/**
 * Weather (Batch 6 step 5): pure parsing and wording (tested). Forecasts from the National Weather Service hourly
 * forecast (api.weather.gov), Open-Meteo as backup; the weather a round was played in from NWS station observations
 * (kept about a week), Open-Meteo as backup.
 */
export type WxHour = { time: string; tempF: number; rainPct: number | null; windMph: number; windDir: string | null; summary: string };
export type WxForecast = { tempLow: number; tempHigh: number; rainPct: number | null; windMph: number; windDir: string | null; summary: string };
export type PlayedWeather = {
  tempF: number;
  windMph: number;
  gustMph: number | null;
  windDir: string | null;
  rainIn: number | null;
  summary: string | null;
  source: 'nws' | 'open-meteo';
  from: string;
  to: string;
};

const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg: number | null | undefined) => (deg == null || !Number.isFinite(deg) ? null : DIRS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]!);
const cToF = (c: number) => (c * 9) / 5 + 32;
const kmhToMph = (k: number) => k / 1.609344;
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/** "10 mph" or "10 to 15 mph" → the higher number. */
export function parseWind(s: unknown): number {
  const ns = String(s ?? '').match(/\d+/g)?.map(Number) ?? [];
  return ns.length ? Math.max(...ns) : 0;
}

/** WMO weather codes (Open-Meteo) in NWS-style words. */
export function weatherCodeText(code: number | null): string {
  if (code == null) return '';
  if (code === 0) return 'Sunny';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Cloudy';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain Showers';
  if (code <= 86) return 'Snow Showers';
  return 'Thunderstorms';
}

/** NWS gridpoint hourly forecast JSON → hours. */
export function parseNwsHourly(json: unknown): WxHour[] {
  const periods = (json as { properties?: { periods?: unknown[] } })?.properties?.periods ?? [];
  return periods.flatMap((p) => {
    const x = p as { startTime?: string; temperature?: number; temperatureUnit?: string; probabilityOfPrecipitation?: { value?: number | null }; windSpeed?: string; windDirection?: string; shortForecast?: string };
    const t = num(x.temperature);
    if (!x.startTime || t === null) return [];
    return [{
      time: new Date(x.startTime).toISOString(),
      tempF: x.temperatureUnit === 'C' ? cToF(t) : t,
      rainPct: num(x.probabilityOfPrecipitation?.value),
      windMph: parseWind(x.windSpeed),
      windDir: x.windDirection || null,
      summary: x.shortForecast ?? '',
    }];
  });
}

/** Open-Meteo hourly JSON (requested with timezone=GMT, °F, mph) → hours. */
export function parseOpenMeteoHourly(json: unknown): WxHour[] {
  const h = (json as { hourly?: Record<string, unknown[]> })?.hourly;
  if (!h?.time) return [];
  return (h.time as string[]).flatMap((t, i) => {
    const temp = num(h.temperature_2m?.[i]);
    if (temp === null) return [];
    return [{
      time: new Date(`${t}Z`).toISOString(),
      tempF: temp,
      rainPct: num(h.precipitation_probability?.[i]),
      windMph: num(h.wind_speed_10m?.[i]) ?? 0,
      windDir: compass(num(h.wind_direction_10m?.[i])),
      summary: weatherCodeText(num(h.weather_code?.[i])),
    }];
  });
}

const mostCommon = <T,>(xs: T[]): T | null => {
  const n = new Map<T, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** The forecast over [from, to): low/high temperature, the highest rain chance, the strongest wind. Null if not covered. */
export function summarize(hours: WxHour[], fromMs: number, toMs: number): WxForecast | null {
  const hs = hours.filter((h) => {
    const t = Date.parse(h.time);
    return t >= fromMs - 30 * 60_000 && t < toMs;
  });
  if (!hs.length) return null;
  const strongest = hs.reduce((a, h) => (h.windMph > a.windMph ? h : a), hs[0]!);
  const rains = hs.map((h) => h.rainPct).filter((r): r is number => r !== null);
  return {
    tempLow: Math.round(Math.min(...hs.map((h) => h.tempF))),
    tempHigh: Math.round(Math.max(...hs.map((h) => h.tempF))),
    rainPct: rains.length ? Math.max(...rains) : null,
    windMph: Math.round(strongest.windMph),
    windDir: strongest.windDir,
    summary: mostCommon(hs.map((h) => h.summary).filter(Boolean)) ?? '',
  };
}

const avg = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

/** NWS station observations JSON → the weather over [from, to]. Null with no temperature readings. */
export function playedFromNws(json: unknown, from: string, to: string): PlayedWeather | null {
  const f = (json as { features?: { properties?: Record<string, { value?: number | null } | string | null> }[] })?.features ?? [];
  const lo = Date.parse(from), hi = Date.parse(to);
  const obs = f.map((x) => x.properties ?? {}).filter((p) => {
    const t = Date.parse(String(p.timestamp ?? ''));
    return t >= lo && t <= hi;
  });
  const v = (p: Record<string, unknown>, k: string) => num((p[k] as { value?: unknown } | null)?.value);
  const temps = obs.map((p) => v(p, 'temperature')).filter((x): x is number => x !== null);
  if (!temps.length) return null;
  const winds = obs.map((p) => v(p, 'windSpeed')).filter((x): x is number => x !== null);
  const gusts = obs.map((p) => v(p, 'windGust')).filter((x): x is number => x !== null);
  const rain = obs.map((p) => v(p, 'precipitationLastHour')).filter((x): x is number => x !== null);
  return {
    tempF: Math.round(cToF(avg(temps))),
    windMph: winds.length ? Math.round(kmhToMph(avg(winds))) : 0,
    gustMph: gusts.length ? Math.round(kmhToMph(Math.max(...gusts))) : null,
    windDir: mostCommon(obs.map((p) => compass(v(p, 'windDirection'))).filter((d): d is string => !!d)),
    rainIn: rain.length ? Math.round((rain.reduce((a, x) => a + x, 0) / 25.4) * 100) / 100 : null,
    summary: mostCommon(obs.map((p) => String(p.textDescription ?? '')).filter(Boolean)),
    source: 'nws',
    from,
    to,
  };
}

/** Open-Meteo hourly JSON (timezone=GMT, °F, mph, inch; with precipitation and wind_gusts_10m) → the weather over [from, to]. */
export function playedFromOpenMeteo(json: unknown, from: string, to: string): PlayedWeather | null {
  const h = (json as { hourly?: Record<string, unknown[]> })?.hourly;
  if (!h?.time) return null;
  const lo = Date.parse(from) - 30 * 60_000, hi = Date.parse(to);
  const idx = (h.time as string[]).map((t, i) => [Date.parse(`${t}Z`), i] as const).filter(([t]) => t >= lo && t <= hi).map(([, i]) => i);
  const col = (k: string) => idx.map((i) => num(h[k]?.[i])).filter((x): x is number => x !== null);
  const temps = col('temperature_2m');
  if (!temps.length) return null;
  const winds = col('wind_speed_10m'), gusts = col('wind_gusts_10m'), rain = col('precipitation');
  return {
    tempF: Math.round(avg(temps)),
    windMph: winds.length ? Math.round(avg(winds)) : 0,
    gustMph: gusts.length ? Math.round(Math.max(...gusts)) : null,
    windDir: mostCommon(col('wind_direction_10m').map((d) => compass(d)!)),
    rainIn: rain.length ? Math.round(rain.reduce((a, x) => a + x, 0) * 100) / 100 : null,
    summary: mostCommon(col('weather_code').map(weatherCodeText).filter(Boolean)),
    source: 'open-meteo',
    from,
    to,
  };
}

/** "65–72°F · 20% rain · Wind 12 mph SSW · Partly Sunny" */
export function forecastText(f: WxForecast): string {
  const temp = f.tempLow === f.tempHigh ? `${f.tempHigh}°F` : `${f.tempLow}–${f.tempHigh}°F`;
  return [temp, f.rainPct !== null ? `${f.rainPct}% rain` : null, `Wind ${f.windMph} mph${f.windDir ? ` ${f.windDir}` : ''}`, f.summary || null].filter(Boolean).join(' · ');
}

/** "68°F · Wind 9 mph W, gusts 18 · 0.12 in rain · Partly Cloudy" */
export function playedText(w: PlayedWeather): string {
  const wind = `Wind ${w.windMph} mph${w.windDir ? ` ${w.windDir}` : ''}${w.gustMph && w.gustMph > w.windMph ? `, gusts ${w.gustMph}` : ''}`;
  return [`${w.tempF}°F`, wind, w.rainIn ? `${w.rainIn} in rain` : null, w.summary].filter(Boolean).join(' · ');
}

/** Forecasts reach about 7 days ahead. */
export const FORECAST_DAYS = 7;

/** The weather now and the next 3 hours, for the scorecard. */
export type WeatherNow = { tempF: number; windMph: number; windDir: string | null; summary: string; rainPct: number | null; at: string };

/** The hour holding `nowMs` (or the next one), with the highest rain chance over it and the next 3 hours. */
export function nowFrom(hours: WxHour[], nowMs: number): WeatherNow | null {
  const sorted = [...hours].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const i = sorted.findIndex((h) => Date.parse(h.time) + 3_600_000 > nowMs);
  if (i < 0 || Date.parse(sorted[i]!.time) - nowMs > 2 * 3_600_000) return null;
  const h = sorted[i]!;
  const rains = sorted.slice(i, i + 4).map((x) => x.rainPct).filter((r): r is number => r !== null);
  return { tempF: Math.round(h.tempF), windMph: Math.round(h.windMph), windDir: h.windDir, summary: h.summary, rainPct: rains.length ? Math.max(...rains) : null, at: h.time };
}

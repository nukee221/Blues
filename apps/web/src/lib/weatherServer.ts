import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { centralInputToIso } from '@/lib/time';
import { nowFrom, parseNwsHourly, parseOpenMeteoHourly, playedFromNws, playedFromOpenMeteo, summarize, type PlayedWeather, type WeatherNow, type WxForecast, type WxHour } from '@/lib/weather';

type Admin = SupabaseClient;
const UA = { 'User-Agent': 'HuntsvilleGolfTour (huntsville.golfformatclub.com)', Accept: 'application/geo+json' };
/** Courses without a map centre use Huntsville. */
export const HUNTSVILLE = { lat: 34.7304, lon: -86.5861 };
const fake = () => process.env.WEATHER_FAKE === '1';
const r4 = (x: number) => Math.round(x * 10000) / 10000; // NWS wants at most 4 decimals

async function getJson(url: string, revalidate: number, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers, next: { revalidate }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function fakeHours(): WxHour[] {
  const start = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  return Array.from({ length: 24 * 7 }, (_, i) => ({ time: new Date(start + i * 3_600_000).toISOString(), tempF: 64 + (i % 24 > 12 ? 24 - (i % 24) : i % 24), rainPct: 20, windMph: 9, windDir: 'SSW', summary: 'Partly Sunny' }));
}

async function nwsPoint(lat: number, lon: number) {
  const p = (await getJson(`https://api.weather.gov/points/${r4(lat)},${r4(lon)}`, 86_400, UA)) as { properties?: { forecastHourly?: string; observationStations?: string } };
  return p.properties ?? {};
}

/** Hourly forecast for the next ~7 days (cached 30 minutes); null if both services are down. */
export async function forecastHours(lat: number, lon: number): Promise<WxHour[] | null> {
  if (fake()) return fakeHours();
  try {
    const url = (await nwsPoint(lat, lon)).forecastHourly;
    if (url) {
      const hours = parseNwsHourly(await getJson(url, 1800, UA));
      if (hours.length) return hours;
    }
  } catch (e) {
    console.warn('[weather] NWS forecast failed', e instanceof Error ? e.message : e);
  }
  try {
    const hours = parseOpenMeteoHourly(await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${r4(lat)}&longitude=${r4(lon)}&hourly=temperature_2m,precipitation_probability,wind_speed_10m,wind_direction_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT&forecast_days=7`, 1800));
    return hours.length ? hours : null;
  } catch (e) {
    console.warn('[weather] Open-Meteo forecast failed', e instanceof Error ? e.message : e);
    return null;
  }
}

/** The forecast for [from, from + hours). */
export async function forecastFor(loc: { lat: number; lon: number }, fromIso: string, hours: number): Promise<WxForecast | null> {
  const hs = await forecastHours(loc.lat, loc.lon);
  const from = Date.parse(fromIso);
  return hs ? summarize(hs, from, from + hours * 3_600_000) : null;
}

/** The weather over [from, to] once played: nearest NWS station, then Open-Meteo. Null if neither has it. */
export async function playedWeather(lat: number, lon: number, from: string, to: string): Promise<PlayedWeather | null> {
  if (fake()) return { tempF: 68, windMph: 9, gustMph: 18, windDir: 'W', rainIn: null, summary: 'Partly Cloudy', source: 'nws', from, to };
  try {
    const list = (await nwsPoint(lat, lon)).observationStations;
    if (list) {
      const st = (await getJson(`${list}?limit=1`, 86_400, UA)) as { features?: { properties?: { stationIdentifier?: string } }[] };
      const id = st.features?.[0]?.properties?.stationIdentifier;
      if (id) {
        const w = playedFromNws(await getJson(`https://api.weather.gov/stations/${id}/observations?start=${encodeURIComponent(from)}&end=${encodeURIComponent(to)}`, 0, UA), from, to);
        if (w) return w;
      }
    }
  } catch (e) {
    console.warn('[weather] NWS observations failed', e instanceof Error ? e.message : e);
  }
  try {
    const d = (iso: string) => new Date(iso).toISOString().slice(0, 10);
    return playedFromOpenMeteo(await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${r4(lat)}&longitude=${r4(lon)}&hourly=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=GMT&start_date=${d(from)}&end_date=${d(to)}`, 0), from, to);
  } catch (e) {
    console.warn('[weather] Open-Meteo history failed', e instanceof Error ? e.message : e);
    return null;
  }
}

/** A tee's course location (map centre), or Huntsville; `exact` false for the fallback. */
export async function teeLocation(admin: Admin, teeId: string): Promise<{ lat: number; lon: number; exact: boolean }> {
  const { data } = await admin.from('tees').select('courses(lat, lon)').eq('id', teeId).maybeSingle();
  const c = (data as unknown as { courses: { lat: number | null; lon: number | null } | null } | null)?.courses;
  return c?.lat != null && c?.lon != null ? { lat: c.lat, lon: c.lon, exact: true } : { ...HUNTSVILLE, exact: false };
}

/** A tour round's play window: the first tee time (Central, 8:00 if none) to 5 hours after the last. */
export async function tourRoundWindow(admin: Admin, roundId: string, playDate: string): Promise<{ from: string; to: string }> {
  const { data } = await admin.from('groups').select('tee_time, play_date').eq('round_id', roundId);
  const times = ((data ?? []) as { tee_time: string | null; play_date: string | null }[])
    .filter((g) => !g.play_date || g.play_date === playDate)
    .map((g) => g.tee_time?.slice(0, 5))
    .filter((t): t is string => !!t)
    .sort();
  const from = centralInputToIso(`${playDate}T${times[0] ?? '08:00'}`);
  const last = centralInputToIso(`${playDate}T${times[times.length - 1] ?? '08:00'}`);
  return { from, to: new Date(Date.parse(last) + 5 * 3_600_000).toISOString() };
}

/**
 * Save the weather for tour rounds that finished in the last 6 days and have none yet (NWS keeps about a week of
 * observations). `eventId` limits it to one event. Errors are logged, never thrown. Before migration 0062: no-op.
 */
export async function saveDueRoundWeather(admin: Admin, eventId?: string): Promise<number> {
  try {
    const since = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    let q = admin.from('rounds').select('id, tee_id, play_date').is('weather', null).gte('play_date', since);
    if (eventId) q = q.eq('event_id', eventId);
    const { data, error } = await q;
    if (error) return 0;
    let saved = 0;
    for (const r of (data ?? []) as { id: string; tee_id: string; play_date: string }[]) {
      const win = await tourRoundWindow(admin, r.id, r.play_date);
      if (Date.parse(win.to) > Date.now()) continue;
      const loc = await teeLocation(admin, r.tee_id);
      const w = await playedWeather(loc.lat, loc.lon, win.from, win.to);
      if (w && !(await admin.from('rounds').update({ weather: w }).eq('id', r.id)).error) saved++;
    }
    return saved;
  } catch (e) {
    console.warn('[weather] saving round weather failed', e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Save an everyday round's weather from its start to its finish (capped at 6 hours). */
export async function saveCasualRoundWeather(admin: Admin, round: { id: string; tee_id: string; created_at: string; finished_at: string | null; play_date?: string }): Promise<PlayedWeather | null> {
  try {
    if (!round.finished_at) return null;
    // A past round typed in later (Batch 7 step 6): finishing it now says nothing about the weather it was played in.
    if (round.play_date && Date.parse(round.finished_at) - Date.parse(`${round.play_date}T23:59:59-06:00`) > 12 * 3_600_000) return null;
    if (Date.now() - Date.parse(round.finished_at) > 6 * 864e5) return null;
    const to = round.finished_at;
    const end = Date.parse(to);
    const from = new Date(Math.min(Math.max(Date.parse(round.created_at), end - 6 * 3_600_000), end - 3_600_000)).toISOString();
    const loc = await teeLocation(admin, round.tee_id);
    const w = await playedWeather(loc.lat, loc.lon, from, to);
    if (w) await admin.from('casual_rounds').update({ weather: w }).eq('id', round.id);
    return w;
  } catch (e) {
    console.warn('[weather] saving everyday round weather failed', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Weather now at a tee's course (for a scorecard being played today); null if unavailable. */
export async function weatherNowAtTee(admin: Admin, teeId: string): Promise<WeatherNow | null> {
  try {
    const loc = await teeLocation(admin, teeId);
    const hs = await forecastHours(loc.lat, loc.lon);
    return hs ? nowFrom(hs, Date.now()) : null;
  } catch {
    return null;
  }
}

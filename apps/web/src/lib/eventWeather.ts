import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { forecastText, playedText, FORECAST_DAYS, type PlayedWeather } from '@/lib/weather';
import { forecastFor, saveDueRoundWeather, teeLocation, tourRoundWindow } from '@/lib/weatherServer';

export type RoundWeather = { roundId: string; label: string; kind: 'forecast' | 'played' | 'later'; text: string; exact: boolean };

export const centralToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/**
 * Weather lines for an event's rounds: the forecast for the tee times (up to 7 days ahead), "closer to the day"
 * (up to 30 days ahead), or the weather it was played in (saved after the round). Service-role client.
 */
export async function eventWeather(admin: SupabaseClient, eventId: string, rounds: { id: string; round_number: number; play_date: string | null; tee_id: string | null; cancelled_at?: string | null }[]): Promise<RoundWeather[]> {
  await saveDueRoundWeather(admin, eventId);
  const { data, error } = await admin.from('rounds').select('id, weather').eq('event_id', eventId);
  const saved = new Map(error ? [] : ((data ?? []) as { id: string; weather: PlayedWeather | null }[]).map((r) => [r.id, r.weather]));
  const today = centralToday();
  const many = rounds.length > 1;
  const out: RoundWeather[] = [];
  for (const r of rounds) {
    if (!r.play_date || !r.tee_id || r.cancelled_at) continue;
    const label = many ? `Round ${r.round_number}` : 'Weather';
    const w = saved.get(r.id);
    const loc = await teeLocation(admin, r.tee_id);
    if (w) {
      out.push({ roundId: r.id, label, kind: 'played', text: playedText(w), exact: loc.exact });
      continue;
    }
    const ahead = daysBetween(today, r.play_date);
    if (ahead < 0) continue;
    if (ahead >= FORECAST_DAYS) {
      if (ahead <= 30) out.push({ roundId: r.id, label, kind: 'later', text: 'Forecast closer to the day', exact: loc.exact });
      continue;
    }
    const win = await tourRoundWindow(admin, r.id, r.play_date);
    const f = await forecastFor(loc, win.from, Math.max(1, Math.min(10, (Date.parse(win.to) - Date.parse(win.from)) / 3_600_000)));
    if (f) out.push({ roundId: r.id, label, kind: 'forecast', text: forecastText(f), exact: loc.exact });
  }
  return out;
}

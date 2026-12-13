import { getT } from '@/lib/i18nServer';
import type { RoundWeather } from '@/lib/eventWeather';

/** Forecast / played-in weather lines for an event's rounds. */
export async function WeatherBox({ items }: { items: RoundWeather[] }) {
  const t = await getT();
  if (!items.length) return null;
  return (
    <section aria-label={t("Weather")} className="card-dark space-y-2 p-4" data-testid="event-weather">
      <h2 className="eyebrow text-[10px] text-silver-400">{t("Weather")}</h2>
      <ul className="space-y-2">
        {items.map((w) => (
          <li key={w.roundId}>
            {items.length > 1 && <span className="eyebrow mr-2 text-[10px] text-gold-400">{w.label}</span>}
            <span className="text-sm text-silver-300">{w.kind === 'forecast' ? t("Forecast for the tee times") : w.kind === 'played' ? t("Played in") : ''}</span>
            <span className="block font-semibold text-white">{w.text}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-silver-400">
        National Weather Service{items.some((w) => !w.exact) ? t("; for Huntsville where the course has no map location") : ''}.
      </p>
    </section>
  );
}

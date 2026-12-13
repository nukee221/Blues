import { useT } from '@/components/LangProvider';
import type { WeatherNow } from '@/lib/weather';

/** One line on the scorecard: temperature, wind (for club choice), rain chance over the next 3 hours. */
export default function WeatherNowLine({ w }: { w: WeatherNow | null | undefined }) {
  const t = useT();
  if (!w) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-silver-300" data-testid="weather-now" aria-label={t("Weather now")}>
      <span className="font-semibold text-white">{w.tempF}°F</span>
      <span>
        {t("Wind")} <span className="font-semibold text-white">{w.windMph} mph{w.windDir ? ` ${w.windDir}` : ''}</span>
      </span>
      {w.rainPct !== null && <span>{w.rainPct}% rain next 3 h</span>}
      {w.summary && <span>{w.summary}</span>}
    </p>
  );
}

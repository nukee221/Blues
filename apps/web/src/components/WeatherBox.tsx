import type { RoundWeather } from '@/lib/eventWeather';

/** Forecast / played-in weather lines for an event's rounds. */
export function WeatherBox({ items }: { items: RoundWeather[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Weather" className="card-dark space-y-2 p-4" data-testid="event-weather">
      <h2 className="eyebrow text-[10px] text-silver-400">Weather</h2>
      <ul className="space-y-2">
        {items.map((w) => (
          <li key={w.roundId}>
            {items.length > 1 && <span className="eyebrow mr-2 text-[10px] text-gold-400">{w.label}</span>}
            <span className="text-sm text-silver-300">{w.kind === 'forecast' ? 'Forecast for the tee times' : w.kind === 'played' ? 'Played in' : ''}</span>
            <span className="block font-semibold text-white">{w.text}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-silver-400">
        National Weather Service{items.some((w) => !w.exact) ? '; for Huntsville where the course has no map location' : ''}.
      </p>
    </section>
  );
}

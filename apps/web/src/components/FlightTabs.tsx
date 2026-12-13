'use client';
import { flightsInUse } from '@/lib/flights';
import { useT } from '@/components/LangProvider';

/** "All · Flight A · Flight B" above a leaderboard; nothing when the event has no flights. */
export default function FlightTabs({ flights, value, onChange }: { flights: Record<string, string> | undefined; value: string | null; onChange: (f: string | null) => void }) {
  const t = useT();
  const used = flightsInUse(flights ?? {});
  if (used.length === 0) return null;
  const chip = (on: boolean) => `min-h-[44px] shrink-0 rounded-full px-4 font-label text-base font-semibold uppercase tracking-wider ${on ? 'bg-gold-400 text-navy-950' : 'border-2 border-white/25 text-silver-300'}`;
  return (
    <div role="group" aria-label={t("Flights")} className="mb-3 flex gap-2 overflow-x-auto">
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>{t("All")}</button>
      {used.map((f) => (
        <button key={f} type="button" aria-pressed={value === f} onClick={() => onChange(f)} className={chip(value === f)}>Flight {f}</button>
      ))}
    </div>
  );
}

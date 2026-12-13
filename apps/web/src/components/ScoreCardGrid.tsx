/**
 * A player's gross scores on each hole, 1–9 + OUT and 10–18 + IN, coloured against par, with the par row under each
 * nine; and who they played with. Shown when a leaderboard row is tapped (past and live rounds alike).
 */
import { useT } from '@/components/LangProvider';
const tone = (g: number | null, par: number | undefined) => {
  if (g == null || par == null) return 'bg-navy-950 text-silver-400';
  const d = g - par;
  return d <= -1 ? 'bg-emerald-600 text-white' : d === 0 ? 'bg-navy-700 text-white' : d === 1 ? 'bg-orange-500 text-navy-950' : 'bg-brandred-600 text-white';
};
const sum = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);

export default function ScoreCardGrid({ gross, pars, label }: { gross: (number | null)[]; pars: number[]; label: string }) {
  const t = useT();
  const nine = (start: number, name: string) => {
    const idx = Array.from({ length: 9 }, (_, i) => start + i);
    return (
      <div className="grid grid-cols-10 gap-0.5">
        {idx.map((n) => {
          const g = gross[n - 1] ?? null;
          return (
            <div key={n} className={`rounded text-center ${tone(g, pars[n - 1])}`} aria-label={`Hole ${n}: ${g == null ? 'not played' : g}${pars[n - 1] ? `, par ${pars[n - 1]}` : ''}`}>
              <span className="block text-[10px] leading-4 opacity-80">{n}</span>
              <span className="block text-sm font-bold leading-5 tabular-nums">{g ?? '·'}</span>
              <span className="block text-[10px] leading-4 opacity-70">{pars[n - 1] ?? ''}</span>
            </div>
          );
        })}
        <div className="rounded bg-gold-400 text-center text-navy-950">
          <span className="block text-[10px] font-semibold leading-4">{name}</span>
          <span className="block text-sm font-bold leading-5 tabular-nums">{sum(idx.map((n) => gross[n - 1] ?? null)) ?? '–'}</span>
          <span className="block text-[10px] leading-4">{sum(idx.map((n) => pars[n - 1] ?? null)) ?? ''}</span>
        </div>
      </div>
    );
  };
  return (
    <div className="space-y-1" aria-label={`${label}: scorecard`}>
      {nine(1, 'OUT')}
      {nine(10, 'IN')}
      <p className="text-[11px] text-silver-400">{t("Gross score, par underneath · green under par · orange bogey · red double or worse")}</p>
    </div>
  );
}

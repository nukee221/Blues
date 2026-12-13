import { useT } from '@/components/LangProvider';
import { nines, pointsTone, type PointsTone } from '@/lib/holePoints';

const TONE: Record<PointsTone, string> = {
  better: 'bg-emerald-600 text-white',
  par: 'bg-navy-700 text-white',
  bogey: 'bg-orange-500 text-navy-950',
  none: 'bg-brandred-600 text-white',
  empty: 'bg-navy-950 text-silver-400',
};

/** A player's (or team's) points on each hole: 1–9 + OUT, 10–18 + IN, coloured against par points. */
export default function HolePointsGrid({ holePoints, parPoints, label }: { holePoints: (number | null)[]; parPoints: number; label: string }) {
  const t = useT();
  const { out, in: inn } = nines(holePoints);
  const nine = (start: number, total: number | null, name: string) => (
    <div className="grid grid-cols-10 gap-0.5">
      {Array.from({ length: 9 }, (_, i) => start + i).map((n) => {
        const p = holePoints[n - 1] ?? null;
        return (
          <div key={n} className={`rounded text-center ${TONE[pointsTone(p, parPoints)]}`} aria-label={`Hole ${n}: ${p == null ? 'not played' : `${p} points`}`}>
            <span className="block text-[10px] leading-4 opacity-80">{n}</span>
            <span className="block text-sm font-bold leading-5 tabular-nums">{p ?? '·'}</span>
          </div>
        );
      })}
      <div className="rounded bg-gold-400 text-center text-navy-950">
        <span className="block text-[10px] font-semibold leading-4">{name}</span>
        <span className="block text-sm font-bold leading-5 tabular-nums">{total ?? '–'}</span>
      </div>
    </div>
  );
  return (
    <div className="space-y-1 px-2 py-2" aria-label={`${label}: points by hole`}>
      {nine(1, out, 'OUT')}
      {nine(10, inn, 'IN')}
      <p className="text-[11px] text-silver-400">{t("Green better than par · orange bogey · red no points")}</p>
    </div>
  );
}

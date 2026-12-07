import Link from 'next/link';
import type { Only } from '@/lib/trophyPage';

/** All / Tour / Everyday, and the number for the "rounds under" streak (a plain form, works without JavaScript). */
export default function TrophyFilters({ path, only, under, extra = {} }: { path: string; only: Only; under?: number; extra?: Record<string, string> }) {
  const href = (o: Only) => `${path}?${new URLSearchParams({ ...extra, only: o, ...(under ? { under: String(under) } : {}) })}`;
  return (
    <div className="space-y-2">
      <nav aria-label="Which rounds" className="grid grid-cols-3 gap-2">
        {([['all', 'All rounds'], ['tour', 'Tour'], ['everyday', 'Everyday']] as const).map(([o, label]) => (
          <Link key={o} href={href(o)} aria-current={only === o ? 'page' : undefined}
            className={`flex min-h-[48px] items-center justify-center rounded-lg border-2 font-semibold ${only === o ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{label}</Link>
        ))}
      </nav>
      {under !== undefined && (
        <form method="get" action={path} className="flex items-center justify-between gap-2">
          {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="hidden" name="only" value={only} />
          <label htmlFor="under" className="text-sm text-silver-300">Streak of rounds under</label>
          <span className="flex items-center gap-2">
            <input id="under" name="under" type="number" inputMode="numeric" min={50} max={150} defaultValue={under}
              className="min-h-[44px] w-20 rounded-lg border-2 border-white/20 bg-navy-800/80 px-2 text-center text-white" />
            <button type="submit" className="min-h-[44px] rounded-lg border-2 border-white/30 px-3 font-semibold">Show</button>
          </span>
        </form>
      )}
    </div>
  );
}

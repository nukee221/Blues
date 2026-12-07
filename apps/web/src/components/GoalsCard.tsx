import Link from 'next/link';
import type { GoalView } from '@/lib/goalsServer';
import type { Suggestion } from '@/lib/goals';
import { MEASURES } from '@/lib/goals';
import { formatShortDate } from '@/lib/time';

const measureText = (g: GoalView) => (g.kind === 'break' ? 'any round since you set it' : g.kind === 'handicap' ? 'your handicap now' : MEASURES.find((m) => m.key === g.measure)!.label.toLowerCase() + ' rounds');

/** One goal: what it is, where I am, a bar from where I started to the target. */
export function GoalRow({ g, children }: { g: GoalView; children?: React.ReactNode }) {
  const pct = Math.round(g.progress * 100);
  return (
    <div className={`rounded-xl p-3 ${g.status === 'reached' ? 'border-2 border-gold-400/70 bg-gold-400/10' : 'bg-navy-800'}`} data-testid="goal">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-white">{g.status === 'reached' ? '🏆 ' : ''}{g.title}</p>
        <p className="shrink-0 text-right"><span className="display text-2xl leading-none text-gold-400">{g.nowText}</span><span className="block text-[11px] text-silver-300">{g.status === 'reached' ? 'reached' : g.kind === 'break' ? 'best since' : 'now'}</span></p>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-navy-950" role="progressbar" aria-label={`${g.title} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${g.status === 'reached' ? 'bg-gold-400' : 'bg-green-400'}`} style={{ width: `${Math.max(pct, g.now === null ? 0 : 3)}%` }} />
      </div>
      <p className="mt-1 text-xs text-silver-300">
        {g.status === 'reached' && g.achievedAt ? `Reached ${formatShortDate(g.achievedAt.slice(0, 10))}` : `Started at ${g.startText} · target ${g.targetText}`}
        {' · '}{measureText(g)}{g.practice ? ', practice counts' : ''}
        {g.deadline && g.status !== 'reached' ? ` · ${g.status === 'missed' ? 'deadline passed' : 'by'} ${formatShortDate(g.deadline)}` : ''}
        {g.status === 'active' && !g.enough ? (g.kind === 'break' ? ' · no round yet since you set it' : ' · needs more rounds with this stat') : ''}
      </p>
      {children}
    </div>
  );
}

/** Me and My stats: my goals in progress (up to 3), or a suggested first goal. Private: only on my own pages. */
export default function GoalsCard({ goals, suggestion }: { goals: GoalView[]; suggestion: Suggestion | null }) {
  const open = goals.filter((g) => g.status !== 'reached').slice(0, 3);
  return (
    <section aria-label="My goals" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 className="eyebrow text-silver-300">My goals</h2>
        <Link href="/goals" className="min-h-[44px] text-sm font-semibold text-gold-400 underline">{goals.length ? 'All goals' : 'Set a goal'}</Link>
      </div>
      {open.map((g) => <GoalRow key={g.id} g={g} />)}
      {!open.length && suggestion && (
        <Link href={`/goals?kind=${suggestion.kind}&target=${suggestion.target}`} className="block rounded-xl border-2 border-dashed border-gold-400/50 p-3">
          <span className="block text-sm text-silver-300">Try this goal</span>
          <span className="block font-semibold text-white">{suggestion.title}</span>
          <span className="block text-xs text-silver-300">{suggestion.why}</span>
        </Link>
      )}
      {!open.length && !suggestion && <p className="text-sm text-silver-300">Set a target for your handicap, scoring, fairways, greens, putting and more. Only you see your goals.</p>}
    </section>
  );
}

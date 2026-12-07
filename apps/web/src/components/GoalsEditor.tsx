'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addGoal, deleteGoal } from '@/actions/goals';
import { GOAL_KINDS, MEASURES, fmt, goalTitle, kindInfo, type GoalKind, type Measure, type Suggestion } from '@/lib/goals';

const chip = (on: boolean) => `min-h-[48px] rounded-lg border-2 px-2 text-sm font-semibold ${on ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/25 text-white'}`;
const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg text-white';

/** A sensible starting target for a kind: the suggestion if there is one, else a step better than now. */
function defaultTarget(kind: GoalKind, now: number | null, sug: Suggestion[]): string {
  const s = sug.find((x) => x.kind === kind);
  if (s) return String(s.target);
  if (now === null) return { handicap: '15', average: '90', break: '90', fairways: '50', greens: '30', putts: '32', updown: '35', threeputts: '1', penalties: '1' }[kind];
  const k = kindInfo(kind);
  const better = k.better === 'lower' ? now - (k.pct ? 5 : 1) : now + 5;
  return String(Math.max(k.min, Math.min(k.max, k.step === 1 ? Math.round(better) : Math.round(better * 10) / 10)));
}

/** Goals page: suggestions to add with one tap, and a form with every option (Batch 7 step 9). */
export default function GoalsEditor({ now, suggestions, initialKind, initialTarget }: {
  now: Partial<Record<GoalKind, number | null>>; suggestions: Suggestion[]; initialKind: GoalKind | null; initialTarget: number | null;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<GoalKind>(initialKind ?? 'average');
  const [target, setTarget] = useState(initialTarget !== null ? String(initialTarget) : defaultTarget(initialKind ?? 'average', now[initialKind ?? 'average'] ?? null, suggestions));
  const [measure, setMeasure] = useState<Measure>('10');
  const [practice, setPractice] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(initialKind !== null);
  const [pending, start] = useTransition();
  const info = kindInfo(kind);
  const t = Number(target);

  const save = (g: { kind: GoalKind; target: number; measure: Measure; practice: boolean; deadline: string | null }) => start(async () => {
    const r = await addGoal(g);
    if (!r.ok) return setMsg(r.error);
    setMsg(`Goal set: ${goalTitle(g.kind, g.target)}`);
    setOpen(false);
    router.refresh();
  });

  return (
    <div className="space-y-4">
      {suggestions.length > 0 && (
        <section aria-label="Suggested goals" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Suggested for you</h2>
          {suggestions.map((s) => (
            <div key={s.kind} className="flex items-center gap-2 rounded-xl border-2 border-dashed border-gold-400/50 p-3">
              <span className="min-w-0 flex-1"><span className="block font-semibold text-white">{s.title}</span><span className="block text-xs text-silver-300">{s.why} · last 10 rounds</span></span>
              <button type="button" disabled={pending} onClick={() => save({ kind: s.kind, target: s.target, measure: '10', practice: false, deadline: null })}
                className="min-h-[44px] shrink-0 rounded-lg bg-gold-400 px-3 text-sm font-bold text-navy-950 disabled:opacity-50" aria-label={`Add goal: ${s.title}`}>Add</button>
            </div>
          ))}
        </section>
      )}

      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="min-h-[52px] w-full rounded-xl border-2 border-gold-400/60 font-semibold text-gold-400">+ Set your own goal</button>
      ) : (
        <section aria-label="New goal" className="space-y-3 rounded-xl bg-navy-800 p-3">
          <h2 className="eyebrow text-gold-400">New goal</h2>
          <fieldset className="space-y-1">
            <legend className="text-sm font-semibold text-silver-300">What</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {GOAL_KINDS.map((k) => (
                <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => { setKind(k.kind); setTarget(defaultTarget(k.kind, now[k.kind] ?? null, suggestions)); }} className={chip(kind === k.kind)}>{k.label}</button>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-silver-300">Target{info.pct ? ' (%)' : ''}{now[kind] != null ? ` · you’re at ${fmt(kind, now[kind] ?? null)}` : ''}</span>
            <input type="number" inputMode="decimal" step={info.step} min={info.min} max={info.max} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target" className={field} />
            {Number.isFinite(t) && target !== '' && <span className="block text-sm text-white" data-testid="goal-preview">{goalTitle(kind, t)}</span>}
          </label>
          {kind !== 'handicap' && kind !== 'break' && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-semibold text-silver-300">Judged on</legend>
              <div className="grid grid-cols-4 gap-1.5">{MEASURES.map((m) => <button key={m.key} type="button" aria-pressed={measure === m.key} onClick={() => setMeasure(m.key)} className={chip(measure === m.key)}>{m.label}</button>)}</div>
            </fieldset>
          )}
          {kind !== 'handicap' && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-semibold text-silver-300">Practice rounds</legend>
              <div className="grid grid-cols-2 gap-1.5">
                {([[false, 'Leave out'], [true, 'Count them']] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={practice === v} onClick={() => setPractice(v)} className={chip(practice === v)}>{l}</button>)}
              </div>
            </fieldset>
          )}
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-silver-300">Deadline (optional)</span>
            <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="Deadline" className={field} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-[52px] rounded-lg border-2 border-white/30 font-semibold">Cancel</button>
            <button type="button" disabled={pending || !Number.isFinite(t) || target === ''} onClick={() => save({ kind, target: t, measure, practice, deadline: deadline || null })} className="btn-gold min-h-[52px] disabled:opacity-50">Save goal</button>
          </div>
        </section>
      )}
      {msg && <p role="status" className="font-semibold text-white">{msg}</p>}
    </div>
  );
}

/** Remove a goal (asks first). */
export function RemoveGoal({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  return sure ? (
    <div className="mt-2 flex items-center gap-2 text-sm">
      <span className="text-silver-300">Remove this goal?</span>
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await deleteGoal(id); if (r.ok) router.refresh(); })} className="min-h-[44px] rounded-lg bg-red-600 px-3 font-semibold text-white">Remove</button>
      <button type="button" onClick={() => setSure(false)} className="min-h-[44px] px-2 text-silver-300 underline">Keep</button>
    </div>
  ) : (
    <button type="button" onClick={() => setSure(true)} aria-label={`Remove goal: ${title}`} className="mt-1 min-h-[44px] text-sm text-silver-300 underline">Remove</button>
  );
}

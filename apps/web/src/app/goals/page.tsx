import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadGoals } from '@/lib/goalsServer';
import { GOAL_KINDS, type GoalKind } from '@/lib/goals';
import { GoalRow } from '@/components/GoalsCard';
import GoalsEditor, { RemoveGoal } from '@/components/GoalsEditor';
import SharePrompt from '@/components/SharePrompt';

export const dynamic = 'force-dynamic';

/** My goals (Batch 7 step 9): private to me. */
export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ kind?: string; target?: string }> }) {
  const { player } = await requireUser();
  const sp = await searchParams;
  const page = await loadGoals(createAdminClient(), player);
  const kind = GOAL_KINDS.some((k) => k.kind === sp.kind) ? (sp.kind as GoalKind) : null;
  const target = sp.target && Number.isFinite(Number(sp.target)) ? Number(sp.target) : null;
  const active = page.goals.filter((g) => g.status === 'active');
  const missed = page.goals.filter((g) => g.status === 'missed');
  const reached = page.goals.filter((g) => g.status === 'reached');
  return (
    <div className="space-y-5">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <h1 className="display text-4xl">My goals</h1>
        <p className="text-silver-300">Only you see your goals. Reach one and it goes in your Trophy room; you choose whether to share it.</p>
      </div>
      {!page.ready && <p className="rounded-lg bg-navy-800 p-3 text-silver-300">Goals are almost ready (waiting for a database update).</p>}
      <SharePrompt asks={page.asks} />
      <section aria-label="Goals in progress" className="space-y-2">
        <h2 className="eyebrow text-silver-300">In progress</h2>
        {active.length ? active.map((g) => <GoalRow key={g.id} g={g}><RemoveGoal id={g.id} title={g.title} /></GoalRow>) : <p className="text-sm text-silver-300">No goals yet. Add a suggestion or set your own.</p>}
      </section>
      {page.ready && <GoalsEditor now={page.now} suggestions={page.suggestions} initialKind={kind} initialTarget={target} />}
      {missed.length > 0 && (
        <section aria-label="Deadline passed" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Deadline passed</h2>
          {missed.map((g) => <GoalRow key={g.id} g={g}><RemoveGoal id={g.id} title={g.title} /></GoalRow>)}
        </section>
      )}
      {reached.length > 0 && (
        <section aria-label="Goals reached" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Reached</h2>
          {reached.map((g) => <GoalRow key={g.id} g={g}><RemoveGoal id={g.id} title={g.title} /></GoalRow>)}
        </section>
      )}
    </div>
  );
}

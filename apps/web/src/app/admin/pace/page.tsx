import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { playerPace } from '@/lib/playerPace';
import { hm } from '@/lib/pace';
import { MIN_ROUNDS, SLOW_OVER } from '@/lib/paceHistory';

export const dynamic = 'force-dynamic';

const over = (m: number) => (m === 0 ? 'on target' : m > 0 ? `${m} min over` : `${-m} min under`);

/** Commissioner: every player's average round time over the last year, slowest first. */
export default async function PaceByPlayerPage() {
  await requireCommissioner();
  const admin = createAdminClient();
  const pace = await playerPace(admin);
  const { data: ppl } = pace.size ? await admin.from('players').select('id, name').in('id', [...pace.keys()]) : { data: [] };
  const rows = ((ppl ?? []) as { id: string; name: string }[])
    .map((p) => ({ ...p, ...pace.get(p.id)! }))
    .sort((a, b) => b.avgOver - a.avgOver || a.name.localeCompare(b.name));
  const slow = rows.filter((r) => r.slow).length;
  return (
    <div className="space-y-4">
      <Link href="/admin" className="inline-flex min-h-[44px] items-center text-green-800">← Admin</Link>
      <h1 className="text-2xl font-bold">Pace by player</h1>
      <p className="text-gray-600">
        Average round time over the last 12 months, from when each group teed off to its last score, against each event’s
        target. Everyone in a group shares its time, so a player who is often in slow groups rises to the top.
        <strong> Slow</strong> = {SLOW_OVER}+ minutes over on average across {MIN_ROUNDS}+ rounds. Make groups keeps slow players apart.
      </p>
      {rows.length === 0 ? (
        <p className="rounded bg-gray-100 p-3">No timed rounds yet. Rounds count once they have tee times and scores entered in the app.</p>
      ) : (
        <>
          <p className="font-semibold">{slow} slow player{slow === 1 ? '' : 's'} · {rows.length} with timed rounds</p>
          <ul className="divide-y rounded border">
            {rows.map((r) => (
              <li key={r.id} className="flex min-h-[56px] items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    {r.name}
                    {r.slow && <span className="ml-2 rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-900">slow</span>}
                  </span>
                  <span className="block text-sm text-gray-600">{r.rounds} round{r.rounds === 1 ? '' : 's'} · average {hm(r.avgMinutes)}</span>
                </span>
                <span className={`shrink-0 text-right text-sm font-semibold ${r.avgOver >= SLOW_OVER ? 'text-red-700' : r.avgOver >= 5 ? 'text-amber-800' : 'text-green-800'}`}>{over(r.avgOver)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

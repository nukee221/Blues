import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { pageOptions, onlyRounds } from '@/lib/trophyPage';
import { trophyRounds } from '@/lib/trophiesServer';
import { recordsBoard } from '@/lib/trophies';
import { RecordsBoardView } from '@/components/TrophyCards';
import TrophyFilters from '@/components/TrophyFilters';

export const dynamic = 'force-dynamic';
const MAX_PEOPLE = 80;

/** Records board (Batch 7 step 5): the best on the tour roster, or in one of my clubs. */
export default async function RecordsBoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { player } = await requireUser();
  const sp = await searchParams;
  const { only } = pageOptions(sp);
  const admin = createAdminClient();
  const { data: cm } = await admin.from('club_members').select('club_id, clubs(name, status, is_tour)').eq('player_id', player.id).eq('status', 'active');
  const clubs = ((cm ?? []) as unknown as { club_id: string; clubs: { name: string; status: string; is_tour: boolean } | null }[])
    .filter((c) => c.clubs && c.clubs.status === 'active' && !c.clubs.is_tour).map((c) => ({ id: c.club_id, name: c.clubs!.name }));
  const scopes = [...(player.on_tour ? [{ id: 'tour', name: 'Tour' }] : []), ...clubs];
  const scope = scopes.find((s) => s.id === sp.scope) ?? scopes[0];
  let people: { id: string; name: string }[] = [];
  if (scope?.id === 'tour') {
    const { data } = await admin.from('players').select('id, name').eq('on_tour', true).limit(MAX_PEOPLE);
    people = (data ?? []) as typeof people;
  } else if (scope) {
    const { data } = await admin.from('club_members').select('players(id, name)').eq('club_id', scope.id).eq('status', 'active').limit(MAX_PEOPLE);
    people = ((data ?? []) as unknown as { players: { id: string; name: string } | null }[]).flatMap((x) => (x.players ? [x.players] : []));
  }
  const withRounds = await Promise.all(people.map(async (p) => ({ ...p, rounds: onlyRounds(await trophyRounds(admin, p.id), only) })));
  const board = recordsBoard(withRounds);
  return (
    <div className="space-y-5">
      <Link href="/trophies" className="inline-flex min-h-[44px] items-center text-silver-300">← Trophy room</Link>
      <div>
        <p className="eyebrow text-gold-400">{scope ? scope.name : 'Records'}</p>
        <h1 className="display text-4xl">Records board</h1>
      </div>
      {scopes.length > 1 && (
        <nav aria-label="Whose records" className="flex flex-wrap gap-2">
          {scopes.map((s) => (
            <Link key={s.id} href={`/trophies/board?${new URLSearchParams({ scope: s.id, only })}`} aria-current={s.id === scope?.id ? 'page' : undefined}
              className={`flex min-h-[44px] items-center rounded-lg border-2 px-3 font-semibold ${s.id === scope?.id ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{s.name}</Link>
          ))}
        </nav>
      )}
      {!scope ? (
        <p className="card-dark p-4 text-silver-300">Join a club to see its records board. <Link href="/clubs" className="font-semibold text-gold-400 underline">My clubs</Link></p>
      ) : (
        <>
          <TrophyFilters path="/trophies/board" only={only} extra={{ scope: scope.id }} />
          <RecordsBoardView board={board} me={player.id} />
        </>
      )}
    </div>
  );
}

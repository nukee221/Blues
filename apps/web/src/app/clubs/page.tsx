import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { myClubs } from '@/lib/clubs';
import ActionButton from '@/components/ActionButton';
import { FindableSwitch, StartClubForm } from '@/components/ClubForms';
import { answerInvite, askToJoin, leaveClub, reviewClub } from '@/actions/clubs';

export const dynamic = 'force-dynamic';

/** My clubs: invites, the clubs I'm on, finding a club to ask to join, starting a club, and (commissioners) new clubs to approve. */
export default async function ClubsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { player } = await requireUser();
  const { q } = await searchParams;
  const admin = createAdminClient();
  const mine = await myClubs(admin, player.id);
  const invites = mine.filter((c) => c.myStatus === 'invited' && c.status === 'active');
  const on = mine.filter((c) => c.myStatus !== 'invited');
  const query = (q ?? '').trim().replace(/[%_\\,()]/g, ' ').slice(0, 60);
  const { data: found } = query.length >= 2
    ? await admin.from('clubs').select('id, name').eq('status', 'active').ilike('name', `%${query}%`).order('name').limit(10)
    : { data: null };
  const known = new Set(mine.map((c) => c.id));
  const { data: pendingClubs } = player.is_commissioner
    ? await admin.from('clubs').select('id, name, players!clubs_created_by_fkey(name)').eq('status', 'pending').order('created_at')
    : { data: null };
  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-gold-400">Clubs</p>
        <h1 className="display text-4xl">My clubs</h1>
        <p className="text-silver-300">Clubs see your League handicap and the rounds behind it, not your other stats.</p>
      </div>

      {invites.length > 0 && (
        <section aria-labelledby="invites" className="card-dark space-y-2 p-4">
          <h2 id="invites" className="eyebrow text-gold-400">Invites</h2>
          <ul className="divide-y divide-white/10">
            {invites.map((c) => (
              <li key={c.id} className="flex min-h-[56px] items-center gap-2 py-2">
                <span className="min-w-0 flex-1 font-semibold">{c.name}</span>
                <ActionButton action={answerInvite.bind(null, c.id, true)} label={`Join ${c.name}`}>Join</ActionButton>
                <ActionButton action={answerInvite.bind(null, c.id, false)} kind="plain" label={`No thanks to ${c.name}`}>No</ActionButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="on" className="space-y-2">
        <h2 id="on" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Your clubs</h2>
        {on.length === 0 ? (
          <p className="text-sm text-silver-300">Not on any club yet. Find one below and ask to join, or wait for an invite.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {on.map((c) => (
              <li key={c.id} className="flex min-h-[60px] items-center gap-2 py-2">
                <Link href={`/clubs/${c.id}`} className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className="block text-sm text-silver-300">
                    {c.status === 'pending' ? 'Waiting for a commissioner to approve' : c.myStatus === 'requested' ? 'You asked to join' : c.myRole === 'admin' ? 'Admin' : 'Member'}
                  </span>
                </Link>
                {c.myStatus === 'requested' && <ActionButton action={leaveClub.bind(null, c.id)} kind="plain" label={`Take back request to ${c.name}`}>Take back</ActionButton>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="find" className="space-y-2">
        <h2 id="find" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Find a club</h2>
        <form className="flex gap-2" action="/clubs">
          <input name="q" defaultValue={q ?? ''} aria-label="Search clubs" placeholder="Club name" className="min-h-[48px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white" />
          <button type="submit" className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold">Search</button>
        </form>
        {found && (found.length === 0 ? <p className="text-sm text-silver-300">No club by that name.</p> : (
          <ul className="divide-y divide-white/10" aria-label="Clubs found">
            {(found as { id: string; name: string }[]).map((c) => (
              <li key={c.id} className="flex min-h-[56px] items-center gap-2 py-2">
                <span className="min-w-0 flex-1 font-semibold">{c.name}</span>
                {known.has(c.id)
                  ? <span className="text-sm text-silver-300">On your list</span>
                  : <ActionButton action={askToJoin.bind(null, c.id)} label={`Ask to join ${c.name}`}>Ask to join</ActionButton>}
              </li>
            ))}
          </ul>
        ))}
      </section>

      <section className="card-dark space-y-3 p-4" aria-labelledby="start">
        <h2 id="start" className="eyebrow text-silver-300">Start a club</h2>
        <StartClubForm />
      </section>

      <section className="card-dark p-4" aria-label="Privacy">
        <FindableSwitch findable={player.findable} />
      </section>

      {pendingClubs && pendingClubs.length > 0 && (
        <section aria-labelledby="approve" className="card-dark space-y-2 p-4">
          <h2 id="approve" className="eyebrow text-gold-400">New clubs to approve</h2>
          <ul className="divide-y divide-white/10">
            {(pendingClubs as unknown as { id: string; name: string; players: { name: string } | null }[]).map((c) => (
              <li key={c.id} className="flex min-h-[56px] items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className="block text-sm text-silver-300">Asked by {c.players?.name ?? 'a player'}</span>
                </span>
                <ActionButton action={reviewClub.bind(null, c.id, true)} label={`Approve ${c.name}`}>Approve</ActionButton>
                <ActionButton action={reviewClub.bind(null, c.id, false)} kind="plain" label={`Turn down ${c.name}`}>No</ActionButton>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

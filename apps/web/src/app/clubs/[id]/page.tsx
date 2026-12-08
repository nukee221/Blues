import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { clubMembers, isClubAdmin, type Club } from '@/lib/clubs';
import { Avatar } from '@/components/Avatar';
import ActionButton from '@/components/ActionButton';
import { InvitePlayers } from '@/components/ClubForms';
import { clubWeeklyGames } from '@/lib/weeklyGameServer';
import { WEEKDAYS } from '@/lib/weeklyGame';
import { money } from '@/lib/games/settle';
import { answerInvite, answerRequest, askToJoin, leaveClub, removeFromClub, setClubRole } from '@/actions/clubs';

export const dynamic = 'force-dynamic';

/** A club: its roster; for its admins, requests to answer, players to invite, roles. */
export default async function ClubPage({ params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const admin = createAdminClient();
  const { data } = await admin.from('clubs').select('id, name, status, is_tour').eq('id', id).maybeSingle();
  const club = data as Club | null;
  if (!club || club.status === 'declined') notFound();
  const members = await clubMembers(admin, club.id);
  const me = members.find((m) => m.playerId === player.id);
  if (club.status === 'pending' && !me) notFound();
  const isAdmin = await isClubAdmin(admin, club, player);
  const active = members.filter((m) => m.status === 'active');
  const asked = members.filter((m) => m.status === 'requested');
  const invited = members.filter((m) => m.status === 'invited');
  const canPlay = club.status === 'active' && (me?.status === 'active' || isAdmin);
  const weekly = canPlay ? await clubWeeklyGames(admin, club.id) : null;
  return (
    <div className="space-y-6">
      <Link href="/clubs" className="inline-flex min-h-[44px] items-center text-silver-300">← My clubs</Link>
      <div>
        <p className="eyebrow text-gold-400">{club.status === 'pending' ? 'Waiting for approval' : isAdmin ? 'You’re an admin' : me?.status === 'active' ? 'Member' : 'Club'}</p>
        <h1 className="display text-4xl">{club.name}</h1>
        <p className="text-silver-300">{active.length} {active.length === 1 ? 'player' : 'players'}</p>
      </div>

      {!me && club.status === 'active' && <ActionButton action={askToJoin.bind(null, club.id)}>Ask to join</ActionButton>}
      {me?.status === 'invited' && (
        <div className="card-dark flex items-center gap-2 p-4">
          <span className="flex-1 font-semibold">You’re invited.</span>
          <ActionButton action={answerInvite.bind(null, club.id, true)}>Join</ActionButton>
          <ActionButton action={answerInvite.bind(null, club.id, false)} kind="plain">No</ActionButton>
        </div>
      )}
      {me?.status === 'requested' && <p className="card-dark p-4 text-silver-300">You asked to join. A club admin will let you in.</p>}

      {weekly && (
        <section aria-labelledby="weekly" className="card-dark space-y-2 p-4">
          <h2 id="weekly" className="eyebrow text-gold-400">Weekly money games</h2>
          {weekly.length === 0 && <p className="text-sm text-silver-300">Same game every week on its day, one pot across all the groups.</p>}
          <ul className="divide-y divide-white/10">
            {weekly.map((g) => (
              <li key={g.id}>
                <Link href={`/clubs/${club.id}/weekly/${g.id}`} className="flex min-h-[56px] flex-col justify-center py-1">
                  <span className="font-semibold">{g.name}</span>
                  <span className="text-sm text-silver-300">Every {WEEKDAYS[g.weekday]} · {g.courseName}{g.buyInCents ? ` · ${money(g.buyInCents)}` : ''}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href={`/clubs/${club.id}/weekly/new`} className="inline-flex min-h-[48px] w-full items-center justify-center rounded-lg border-2 border-gold-400/60 font-semibold text-gold-400">New weekly game</Link>
        </section>
      )}

      {isAdmin && club.status === 'active' && asked.length > 0 && (
        <section aria-labelledby="asked" className="card-dark space-y-2 p-4">
          <h2 id="asked" className="eyebrow text-gold-400">Asked to join</h2>
          <ul className="divide-y divide-white/10">
            {asked.map((m) => (
              <li key={m.playerId} className="flex min-h-[56px] items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                <ActionButton action={answerRequest.bind(null, club.id, m.playerId, true)} label={`Let ${m.name} in`}>Let in</ActionButton>
                <ActionButton action={answerRequest.bind(null, club.id, m.playerId, false)} kind="plain" label={`Turn down ${m.name}`}>No</ActionButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isAdmin && club.status === 'active' && (
        <section aria-labelledby="invite" className="card-dark space-y-3 p-4">
          <h2 id="invite" className="eyebrow text-silver-300">Invite players</h2>
          <InvitePlayers clubId={club.id} />
          {invited.length > 0 && (
            <ul className="divide-y divide-white/10" aria-label="Invited">
              {invited.map((m) => (
                <li key={m.playerId} className="flex min-h-[52px] items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 truncate">{m.name} <span className="text-sm text-silver-300">· invited</span></span>
                  <ActionButton action={removeFromClub.bind(null, club.id, m.playerId)} kind="plain" label={`Take back invite to ${m.name}`}>Take back</ActionButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(me?.status === 'active' || isAdmin) && (
        <section aria-labelledby="roster" className="space-y-2">
          <h2 id="roster" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Roster</h2>
          <ul className="divide-y divide-white/10">
            {active.map((m) => (
              <li key={m.playerId} className="flex min-h-[60px] items-center gap-3 py-2">
                <Avatar playerId={m.playerId} name={m.name} photoVersion={m.photoVersion} size={36} />
                {isAdmin ? (
                  <Link href={`/clubs/${club.id}/players/${m.playerId}`} className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.name}</span>
                    <span className="block text-sm text-silver-300">{m.role === 'admin' ? 'Admin · ' : ''}Handicap and rounds →</span>
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.name}</span>
                    {m.role === 'admin' && <span className="block text-sm text-silver-300">Admin</span>}
                  </span>
                )}
                {isAdmin && !club.is_tour && m.playerId !== player.id && (
                  <ActionButton action={setClubRole.bind(null, club.id, m.playerId, m.role === 'admin' ? 'member' : 'admin')} kind="plain" label={m.role === 'admin' ? `Make ${m.name} a member` : `Make ${m.name} an admin`}>
                    {m.role === 'admin' ? 'Make member' : 'Make admin'}
                  </ActionButton>
                )}
                {isAdmin && !club.is_tour && m.role !== 'admin' && (
                  <ActionButton action={removeFromClub.bind(null, club.id, m.playerId)} kind="plain" label={`Remove ${m.name}`} confirm={`Remove ${m.name} from ${club.name}?`}>Remove</ActionButton>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {me?.status === 'active' && !club.is_tour && (
        <ActionButton action={leaveClub.bind(null, club.id)} kind="plain" confirm={`Leave ${club.name}?`}>Leave this club</ActionButton>
      )}
    </div>
  );
}

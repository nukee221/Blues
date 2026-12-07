import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isClubAdmin, type Club } from '@/lib/clubs';
import { playerLeagueHandicap } from '@/lib/leagueHandicapServer';
import { formatHandicap } from '@/lib/handicapFormat';
import { Avatar } from '@/components/Avatar';
import LeagueHandicapCard from '@/components/LeagueHandicapCard';

export const dynamic = 'force-dynamic';

/** Club admin: a member's handicap and the rounds behind it (nothing else). */
export default async function ClubMemberPage({ params }: { params: Promise<{ id: string; playerId: string }> }) {
  const { player } = await requireUser();
  const { id, playerId } = await params;
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(playerId).success) notFound();
  const admin = createAdminClient();
  const { data } = await admin.from('clubs').select('id, name, status, is_tour').eq('id', id).maybeSingle();
  const club = data as Club | null;
  if (!club || club.status !== 'active' || !(await isClubAdmin(admin, club, player))) notFound();
  const { data: m } = await admin.from('club_members').select('status').eq('club_id', club.id).eq('player_id', playerId).maybeSingle();
  if (m?.status !== 'active') notFound();
  const { data: who } = await admin.from('players').select('id, name, handicap_index, handicap_source, home_club, photo_version').eq('id', playerId).single();
  const p = who as { id: string; name: string; handicap_index: number | null; handicap_source: string | null; home_club: string | null; photo_version: number };
  const league = await playerLeagueHandicap(admin, p);
  const first = p.name.split(' ')[0] ?? p.name;
  return (
    <div className="space-y-6">
      <Link href={`/clubs/${club.id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {club.name}</Link>
      <div className="flex items-center gap-4">
        <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={72} />
        <div className="min-w-0">
          <h1 className="display text-3xl">{p.name}</h1>
          {p.home_club && <p className="text-sm text-silver-300">{p.home_club}</p>}
        </div>
      </div>
      {league ? <LeagueHandicapCard league={league} who={first} /> : (
        <section className="card-dark p-4" data-testid="ghin-handicap">
          <h2 className="eyebrow text-silver-300">Handicap</h2>
          <p className="display text-4xl">{formatHandicap(p.handicap_index)}</p>
          <p className="text-sm text-silver-300">From {p.handicap_source}.</p>
        </section>
      )}
    </div>
  );
}

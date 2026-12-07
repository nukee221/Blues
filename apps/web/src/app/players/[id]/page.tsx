import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadFeed } from '@/lib/feedServer';
import { playerLeagueHandicap } from '@/lib/leagueHandicapServer';
import { formatHandicap } from '@/lib/handicapFormat';
import { Avatar } from '@/components/Avatar';
import FollowButton from '@/components/FollowButton';
import FeedCard from '@/components/FeedCard';

export const dynamic = 'force-dynamic';

/** A player's page: handicap, followers and following, their recent rounds. */
export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { player: me } = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const admin = createAdminClient();
  const { data } = await admin.from('players').select('id, name, handicap_index, handicap_source, home_club, photo_version, on_tour').eq('id', id).maybeSingle();
  if (!data) notFound();
  const p = data as { id: string; name: string; handicap_index: number | null; handicap_source: string | null; home_club: string | null; photo_version: number; on_tour: boolean };
  const [league, { count: followers }, { count: following }, { data: mine }, items] = await Promise.all([
    playerLeagueHandicap(admin, p),
    admin.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', p.id),
    admin.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', p.id),
    admin.from('follows').select('followee_id').eq('follower_id', me.id).eq('followee_id', p.id).maybeSingle(),
    loadFeed(admin, me.id, [p.id], 20),
  ]);
  const hcp = league ? (league.value !== null ? `League handicap ${formatHandicap(league.value)}` : null) : p.handicap_index !== null ? `${p.handicap_source ?? 'Handicap'} ${formatHandicap(p.handicap_index)}` : null;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={80} />
        <div className="min-w-0 flex-1">
          <h1 className="display text-3xl">{p.name}</h1>
          {p.home_club && <p className="truncate text-sm text-silver-300">{p.home_club}</p>}
          {hcp && <p className="text-sm text-silver-300" data-testid="player-handicap">{hcp}</p>}
        </div>
      </div>
      <div className="flex items-center gap-4">
        <Link href={`/players/${p.id}/follows?tab=followers`} className="min-h-[44px] py-2"><span className="display text-2xl">{followers ?? 0}</span> <span className="text-silver-300">followers</span></Link>
        <Link href={`/players/${p.id}/follows?tab=following`} className="min-h-[44px] py-2"><span className="display text-2xl">{following ?? 0}</span> <span className="text-silver-300">following</span></Link>
        <span className="flex-1" />
        {p.id !== me.id && <FollowButton playerId={p.id} following={!!mine} name={p.name} dark />}
      </div>
      <Link href={`/players/${p.id}/trophies`} className="block text-sm font-semibold text-gold-400 underline">Trophy room →</Link>
      {p.on_tour && me.on_tour && <Link href={`/standings/${p.id}`} className="block text-sm font-semibold text-gold-400 underline">Tour results →</Link>}
      <h2 className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Recent rounds</h2>
      {items.length === 0 ? <p className="text-silver-300">No finished rounds yet.</p> : items.map((it) => <FeedCard key={it.key} item={it} viewerId={me.id} canModerate={me.is_commissioner} />)}
    </div>
  );
}

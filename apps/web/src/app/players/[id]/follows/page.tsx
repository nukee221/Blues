import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { Avatar } from '@/components/Avatar';
import FollowButton from '@/components/FollowButton';
import FindFriends from '@/components/FindFriends';

export const dynamic = 'force-dynamic';

/** Who a player follows, and who follows them. */
export default async function FollowsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; find?: string }> }) {
  const { player: me } = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = sp.tab === 'following' ? 'following' : 'followers';
  if (!z.string().uuid().safeParse(id).success) notFound();
  const admin = createAdminClient();
  const { data: who } = await admin.from('players').select('id, name').eq('id', id).maybeSingle();
  if (!who) notFound();
  const { data: rows } = tab === 'followers'
    ? await admin.from('follows').select('follower_id').eq('followee_id', id)
    : await admin.from('follows').select('followee_id').eq('follower_id', id);
  const ids = ((rows ?? []) as { follower_id?: string; followee_id?: string }[]).map((r) => (r.follower_id ?? r.followee_id)!);
  const [{ data: people }, { data: mine }] = await Promise.all([
    ids.length ? admin.from('players').select('id, name, photo_version, home_club').in('id', ids).order('name') : Promise.resolve({ data: [] }),
    admin.from('follows').select('followee_id').eq('follower_id', me.id),
  ]);
  const iFollow = new Set(((mine ?? []) as { followee_id: string }[]).map((f) => f.followee_id));
  const tabCls = (on: boolean) => `flex min-h-[48px] flex-1 items-center justify-center border-b-2 font-label font-semibold uppercase tracking-wider ${on ? 'border-gold-400 text-gold-400' : 'border-white/20 text-silver-300'}`;
  return (
    <div className="space-y-4">
      <Link href={`/players/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {who.name}</Link>
      <nav className="flex" aria-label="Followers and following">
        <Link href={`/players/${id}/follows?tab=followers`} aria-current={tab === 'followers' ? 'page' : undefined} className={tabCls(tab === 'followers')}>Followers</Link>
        <Link href={`/players/${id}/follows?tab=following`} aria-current={tab === 'following' ? 'page' : undefined} className={tabCls(tab === 'following')}>Following</Link>
      </nav>
      {ids.length === 0 ? (
        <p className="text-silver-300">{tab === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</p>
      ) : (
        <ul className="divide-y divide-white/10" aria-label={tab === 'followers' ? 'Followers' : 'Following'}>
          {((people ?? []) as { id: string; name: string; photo_version: number; home_club: string | null }[]).map((p) => (
            <li key={p.id} className="flex min-h-[60px] items-center gap-3 py-2">
              <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={36} />
              <Link href={`/players/${p.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{p.name}</span>
                {p.home_club && <span className="block truncate text-xs text-silver-400">{p.home_club}</span>}
              </Link>
              {p.id !== me.id && <FollowButton playerId={p.id} following={iFollow.has(p.id)} name={p.name} dark />}
            </li>
          ))}
        </ul>
      )}
      {id === me.id && <FindFriends meId={me.id} find={sp.find ?? ''} action={`/players/${id}/follows`} keep={{ tab }} iFollow={iFollow} />}
    </div>
  );
}

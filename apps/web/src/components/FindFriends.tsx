import Link from 'next/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { getT } from '@/lib/i18nServer';
import { Avatar } from '@/components/Avatar';
import FollowButton from '@/components/FollowButton';

/**
 * Find friends (Stephen, 2026-12-13): anyone with an account, by name. Only name, photo and home club are shown.
 * On Me and on your own Followers / Following page. `action` is the page the search form goes back to; `keep` its other settings (the tab).
 */
export default async function FindFriends({ meId, find: raw, action, keep = {}, iFollow, dark = true }: { meId: string; find: string; action: string; keep?: Record<string, string>; iFollow: Set<string>; dark?: boolean }) {
  const t = await getT();
  const find = raw.trim().slice(0, 60);
  const found = find.length >= 2
    ? (((await createAdminClient().from('players').select('id, name, photo_version, home_club').not('user_id', 'is', null).neq('id', meId)
      .ilike('name', `%${find.replace(/[\\%_]/g, (c) => `\\${c}`)}%`).order('name').limit(20)).data ?? []) as { id: string; name: string; photo_version: number; home_club: string | null }[])
    : null;
  return (
    <section aria-labelledby="find-friends" className="space-y-2">
      <h2 id="find-friends" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">{t('Find friends')}</h2>
      <form action={`${action}#find-friends`} className="flex gap-2">
        {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input name="find" defaultValue={find} aria-label={t('Search players by name')} placeholder={t('Name')} autoComplete="off" className="min-h-[48px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white" />
        <button type="submit" className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold">{t('Search')}</button>
      </form>
      {find.length === 1 && <p className="text-sm text-silver-300">{t('Type at least 2 letters.')}</p>}
      {found && found.length === 0 && <p className="text-sm text-silver-300">{t('No one on the app by that name yet.')}</p>}
      {found && found.length > 0 && (
        <ul className="divide-y divide-white/10" aria-label={t('Players found')}>
          {found.map((p) => (
            <li key={p.id} className="flex min-h-[60px] items-center gap-3 py-2">
              <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={36} />
              <Link href={`/players/${p.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-white">{p.name}</span>
                {p.home_club && <span className="block truncate text-xs text-silver-400">{p.home_club}</span>}
              </Link>
              <FollowButton playerId={p.id} following={iFollow.has(p.id)} name={p.name} dark={dark} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

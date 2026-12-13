import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { Avatar } from '@/components/Avatar';
import { formatHandicap } from '@/lib/handicapFormat';
import ProfileForm from './ProfileForm';
import LogOutForm from './LogOutForm';
import { StylePicker } from '@/components/StylePicker';
import { getMyFollows } from '@/actions/follows';
import { getT } from '@/lib/i18nServer';
import { LangPicker } from '@/components/LangPicker';
import FollowButton from '@/components/FollowButton';
import { formatPos } from '@/lib/leaderboardFormat';
import { formatPoints } from '@/lib/standings';
import { createAdminClient } from '@/lib/supabase/admin';
import { playerLeagueHandicap } from '@/lib/leagueHandicapServer';
import { MIN_ROUNDS } from '@/lib/leagueHandicap';
import { loadGoals } from '@/lib/goalsServer';
import GoalsCard from '@/components/GoalsCard';

export const dynamic = 'force-dynamic';

export default async function MePage({ searchParams }: { searchParams: Promise<{ find?: string }> }) {
  const { player } = await requireUser();
  const admin = createAdminClient();
  const t = await getT();
  // Find friends (Stephen, 2026-12-13): anyone with an account, by name. Only name, photo and home club are shown.
  const find = ((await searchParams).find ?? '').trim().slice(0, 60);
  const found = find.length >= 2
    ? (((await admin.from('players').select('id, name, photo_version, home_club').not('user_id', 'is', null).neq('id', player.id)
      .ilike('name', `%${find.replace(/[\\%_]/g, (c) => `\\${c}`)}%`).order('name').limit(20)).data ?? []) as { id: string; name: string; photo_version: number; home_club: string | null }[])
    : null;
  // All at once (Stephen, Dec 2026: Me was the slowest page).
  const [follows, league, { count: followerCount }, { count: invites }, goals] = await Promise.all([
    getMyFollows(),
    playerLeagueHandicap(admin, player),
    admin.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', player.id),
    admin.from('club_members').select('club_id', { count: 'exact', head: true }).eq('player_id', player.id).eq('status', 'invited'),
    loadGoals(admin, player),
  ]);
  const f = follows?.ok ? follows.data : { following: [], suggestions: [] };
  return (
    <div className="space-y-6">
      <p className="eyebrow text-gold-400">{t("Your profile")}</p>
      <div className="flex items-center gap-4">
        <Avatar playerId={player.id} name={player.name} photoVersion={player.photo_version} size={96} />
        <div className="min-w-0">
          <h1 className="display text-4xl">{t("Me")}</h1>
          <p className="mt-1 truncate text-lg font-semibold">{player.name}</p>
          <p className="truncate text-sm text-silver-300">{player.email}</p>
          {(player.on_tour || player.handicap_index !== null || player.home_club) && (
            <p className="text-sm text-silver-300">
              {(player.on_tour || player.handicap_index !== null) && <>{t('Index')} <span className="font-semibold text-white">{formatHandicap(player.handicap_index)}</span></>}
              {player.home_club && <>{(player.on_tour || player.handicap_index !== null) ? ' · ' : ''}{player.home_club}</>}
            </p>
          )}
          <p className="text-sm text-silver-300">
            <Link href={`/players/${player.id}/follows?tab=followers`} className="font-semibold text-white underline">{t('{n} followers', { n: followerCount ?? 0 })}</Link>
            {' · '}
            <Link href={`/players/${player.id}/follows?tab=following`} className="font-semibold text-white underline">{t('{n} following', { n: f.following.length })}</Link>
          </p>
          {league && (
            <p className="text-sm text-silver-300" data-testid="league-handicap">
              {t('League handicap')}{' '}
              {league.value !== null
                ? <span className="font-semibold text-white">{formatHandicap(league.value)}</span>
                : <>{t(MIN_ROUNDS - league.counted === 1 ? 'after {n} more round' : 'after {n} more rounds', { n: MIN_ROUNDS - league.counted })}</>}
            </p>
          )}
        </div>
      </div>

      {!player.on_tour && (
        <p className="card-dark p-4 text-sm text-silver-300" data-testid="no-club">
          {t("You’re not on the tour roster. Play rounds here to build your League handicap, and join clubs on the Clubs page.")}
        </p>
      )}

      <section aria-label="Everyday rounds" className="grid grid-cols-2 gap-3">
        <Link href="/feed" className="btn-gold col-span-2 min-h-[56px]">{t("Feed")}</Link>
        <Link href="/rounds/new" className="btn-gold min-h-[56px]">{t("Start a round")}</Link>
        <Link href="/rounds" className="btn-red min-h-[56px]">{t("My rounds")}</Link>
        <Link href="/stats" className="btn-red min-h-[56px]">{t("My stats")}</Link>
        <Link href="/me/bag" className="btn-red min-h-[56px]">{t("My bag")}</Link>
        <Link href="/me/pay" className="btn-red min-h-[56px]">Venmo / Cash App</Link>
        <Link href="/trophies" className="btn-red min-h-[56px]">{t("Trophy room")}</Link>
        <Link href="/clubs" className="btn-red min-h-[56px]">{t('My clubs')}{invites ? ` (${invites})` : ''}</Link>
      </section>

      {goals.ready && <GoalsCard goals={goals.goals} suggestion={goals.suggestions[0] ?? null} />}

      <section className="card-dark space-y-3 p-4">
        <h2 className="eyebrow text-silver-300">{t("Photo and club")}</h2>
        <p className="text-sm text-silver-300">{player.on_tour ? t("Shown next to your name on the standings and leaderboards.") : t("Shown next to your name on your rounds.")}</p>
        <ProfileForm homeClub={player.home_club} hasPhoto={player.photo_version > 0} />
      </section>

      <section className="card-dark space-y-3 p-4" aria-label="Language">
        <h2 className="eyebrow text-silver-300">Language / Idioma</h2>
        <LangPicker />
      </section>

      <section className="card-dark space-y-3 p-4">
        <h2 className="eyebrow text-silver-300">{t('App style')}</h2>
        <p className="text-sm text-silver-300">{t("How the app looks for you. Nobody else sees your choice.")}</p>
        <StylePicker current={player.app_style} />
      </section>

      <section aria-labelledby="following" className="space-y-2">
        <h2 id="following" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
          <span>{t('Following')}</span>
          <span className="display text-2xl tracking-normal text-white">{f.following.length}</span>
        </h2>
        {f.following.length === 0 ? (
          <p className="text-sm text-silver-300">{t("Follow players from their page, or from the suggestions below. Their rounds show in your Feed.")}</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {f.following.map((p) => (
              <li key={p.playerId} className="flex min-h-[60px] items-center gap-3 py-2">
                <Avatar playerId={p.playerId} name={p.name} photoVersion={p.photoVersion} size={36} />
                <Link href={`/players/${p.playerId}`} className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{p.name}</span>
                  <span className="block truncate text-xs text-silver-400">
                    {p.position != null ? `${formatPos(p.position, p.tied)} · ${formatPoints(p.points ?? 0)} ${t('pts')}` : t("No points yet")}
                    {p.nextEvent ? ` · ${t('next:')} ${p.nextEvent.name}` : ''}
                  </span>
                </Link>
                <FollowButton playerId={p.playerId} following name={p.name} dark />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="find-friends" className="space-y-2">
        <h2 id="find-friends" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">{t("Find friends")}</h2>
        <form action="/me#find-friends" className="flex gap-2">
          <input name="find" defaultValue={find} aria-label={t('Search players by name')} placeholder={t('Name')} autoComplete="off" className="min-h-[48px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white" />
          <button type="submit" className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold">{t("Search")}</button>
        </form>
        {find.length === 1 && <p className="text-sm text-silver-300">{t("Type at least 2 letters.")}</p>}
        {found && found.length === 0 && <p className="text-sm text-silver-300">{t("No one on the app by that name yet.")}</p>}
        {found && found.length > 0 && (
          <ul className="divide-y divide-white/10" aria-label={t('Players found')}>
            {found.map((p) => {
              const following = f.following.some((x) => x.playerId === p.id);
              return (
                <li key={p.id} className="flex min-h-[60px] items-center gap-3 py-2">
                  <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={36} />
                  <Link href={`/players/${p.id}`} className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-white">{p.name}</span>
                    {p.home_club && <span className="block truncate text-xs text-silver-400">{p.home_club}</span>}
                  </Link>
                  <FollowButton playerId={p.id} following={following} name={p.name} dark />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {f.suggestions.length > 0 && (
        <section aria-labelledby="may-know" className="space-y-2">
          <h2 id="may-know" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">{t("People you may know")}</h2>
          <ul className="divide-y divide-white/10">
            {f.suggestions.map((p) => (
              <li key={p.playerId} className="flex min-h-[60px] items-center gap-3 py-2">
                <Avatar playerId={p.playerId} name={p.name} photoVersion={p.photoVersion} size={36} />
                <Link href={`/players/${p.playerId}`} className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{p.name}</span>
                  <span className="block truncate text-xs text-silver-400">{p.reasons.map((r) => t(r)).join(' · ')}</span>
                </Link>
                <FollowButton playerId={p.playerId} following={false} name={p.name} dark />
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link href="/me/password" className="card-dark flex min-h-[56px] items-center justify-between px-4 font-semibold">
        <span>{t("Password for signing in")}</span>
        <span className="text-gold-400">{t("Set or change →")}</span>
      </Link>

      {player.on_tour && <Link href="/me/pin" className="card-dark flex min-h-[56px] items-center justify-between px-4 font-semibold">
        <span>{t("PIN for signing cards")}</span>
        <span className="text-gold-400">{t(player.has_pin ? 'Change' : 'Set PIN')} →</span>
      </Link>}

      <LogOutForm className="flex min-h-[56px] w-full items-center justify-center rounded-xl border-2 border-white/30 font-label text-lg font-semibold uppercase tracking-wider text-white hover:border-brandred-500 hover:text-brandred-500" />
    </div>
  );
}

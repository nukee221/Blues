import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { Avatar } from '@/components/Avatar';
import { formatHandicap } from '@/lib/handicapFormat';
import ProfileForm from './ProfileForm';
import LogOutForm from './LogOutForm';
import { NotificationSettings } from './NotificationSettings';
import { StylePicker } from '@/components/StylePicker';
import { inAppPlatform, styleInUse } from '@/lib/inApp';
import { getMyFollows } from '@/actions/follows';
import { getT } from '@/lib/i18nServer';
import { LangPicker } from '@/components/LangPicker';
import FindFriends from '@/components/FindFriends';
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
  const platform = await inAppPlatform();
  const admin = createAdminClient();
  const t = await getT();
  const find = (await searchParams).find ?? '';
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
        <Link href="/me/pay" className="btn-red min-h-[56px] text-center leading-tight">Venmo / Cash App</Link>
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
        {/* The style on screen: in the iPhone app that is Apple style until they pick one. */}
        <StylePicker current={styleInUse({ platform, saved: player.app_style, chosen: player.app_style_chosen !== false })} />
      </section>

      {platform && (
        <NotificationSettings
          platform={platform}
          initial={{
            tee: player.notify_tee !== false, results: player.notify_results !== false, chat: player.notify_chat !== false,
            follows: player.notify_follows !== false, emailTee: player.email_tee !== false, emailResults: player.email_results !== false,
          }}
        />
      )}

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

      <FindFriends meId={player.id} find={find} action="/me" iFollow={new Set(f.following.map((x) => x.playerId))} />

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
      <div className="flex justify-between gap-3 text-sm">
        <Link href="/privacy" className="inline-flex min-h-[44px] items-center text-silver-300 underline">{t("Privacy")}</Link>
        <Link href="/me/delete" className="inline-flex min-h-[44px] items-center text-silver-300 underline">{t("Delete my account")}</Link>
      </div>
    </div>
  );
}

import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { feedPeople, loadFeed } from '@/lib/feedServer';
import FeedCard from '@/components/FeedCard';
import { roundsInPlay } from '@/lib/inPlayServer';
import { RoundsInPlay } from '@/components/RoundsInPlay';
import SavedScreen from '@/components/SavedScreen';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

/** The feed: finished rounds from me and the people I follow, newest first. */
export default async function FeedPage() {
  const t = await getT();
  const { player } = await requireUser();
  const admin = createAdminClient();
  // The feed and the rounds in play at the same time (speed, Dec 2026).
  const [[people, items], inPlay] = await Promise.all([
    feedPeople(admin, player.id).then(async (people) => [people, await loadFeed(admin, player.id, people)] as const),
    roundsInPlay(admin, player.id),
  ]);
  return (
    <div className="space-y-4" data-hgt-home="">
      <SavedScreen renderedAt={Date.now()} />
      <RoundsInPlay rounds={inPlay} />
      <div>
        <p className="eyebrow text-gold-400">{t("Rounds from you and the people you follow")}</p>
        <h1 className="display text-4xl">{t("Feed")}</h1>
      </div>
      {people.length === 1 && (
        <p className="card-dark p-4 text-silver-300">
          {t("You’re not following anyone yet. Find people on")} <Link href="/me#find-friends" className="font-semibold text-gold-400 underline">{t("Me")}</Link> {t("(Find friends), your clubs, or anyone’s page.")}
        </p>
      )}
      {items.length === 0 ? (
        <p className="text-silver-300">{t("No finished rounds yet. Finished tour and everyday rounds show up here.")}</p>
      ) : (
        items.map((it) => <FeedCard key={it.key} item={it} viewerId={player.id} canModerate={player.is_commissioner} />)
      )}
    </div>
  );
}

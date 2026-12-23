import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { casualRoundView, roundForMe } from '@/lib/casualRoundServer';
import CasualCard from '@/components/CasualCard';
import ExportPanel from '@/components/ExportPanel';
import { otherGroups, reactionsFor } from '@/lib/otherGroupsServer';
import RegisterServiceWorker from '@/app/c/RegisterServiceWorker';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { player } = await requireUser();
  const { id } = await params;
  const admin = createAdminClient();
  const r = await roundForMe(admin, id, player.id);
  if (!r) notFound();
  // The card, and other groups out today playing games (0084) with the reactions this group got, all at once.
  const [view, groups, reactions] = await Promise.all([casualRoundView(admin, r, player.id), otherGroups(admin, r.id), reactionsFor(admin, [r.id])]);
  return (
    <div className={`space-y-2 ${view.finished ? '' : '-mt-2'}`} data-hgt-round="">
      {/* Opens with no signal after one visit (Terry's dinosaur, Dec 2026). */}
      {!view.finished && <RegisterServiceWorker scope="/rounds/" />}
      {/* While playing, this link is in the card's Round menu, so the hole starts higher on the screen. */}
      {view.finished && <Link href="/rounds" className="inline-flex min-h-[44px] items-center text-silver-300">{t("← My rounds")}</Link>}
      <CasualCard view={view} me={player.id} groups={groups} reactions={reactions.get(r.id) ?? []} />
      <ExportPanel href={`/rounds/${r.id}/export`} title={t("Export this round")} group={view.players.length > 1} />
    </div>
  );
}

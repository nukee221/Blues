import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { casualRoundView, roundForMe } from '@/lib/casualRoundServer';
import WholeCard from '@/components/WholeCard';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

/** The whole card on one page (Batch 7 step 6): type every hole at once, for a round already played. */
export default async function WholeCardPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { player } = await requireUser();
  const { id } = await params;
  const admin = createAdminClient();
  const r = await roundForMe(admin, id, player.id);
  if (!r) notFound();
  const view = await casualRoundView(admin, r, player.id);
  return (
    <div className="space-y-2">
      <Link href={`/rounds/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">{t("← Hole by hole")}</Link>
      <WholeCard view={view} />
    </div>
  );
}

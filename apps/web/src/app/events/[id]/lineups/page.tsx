import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getLineupView } from '@/actions/ryderLineups';
import LineupRoom from './LineupRoom';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function LineupsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireTourPlayer();
  const { id } = await params;
  const result = await getLineupView(id);
  if (!result.ok) notFound();
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/events/${id}`} className="eyebrow inline-flex min-h-[44px] items-center text-silver-300">
          ← {result.data.eventName}
        </Link>
        <h1 className="display text-5xl">
          {t("Line")}<span className="text-gold-grad">{t("ups")}</span>
        </h1>
      </div>
      <LineupRoom initial={result.data} />
    </div>
  );
}

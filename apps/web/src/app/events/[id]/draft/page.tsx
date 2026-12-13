import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getDraftView } from '@/actions/ryderDraft';
import DraftRoom from './DraftRoom';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireTourPlayer();
  const { id } = await params;
  const result = await getDraftView(id);
  if (!result.ok) notFound();
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/events/${id}`} className="eyebrow inline-flex min-h-[44px] items-center text-silver-300">
          ← {result.data.eventName}
        </Link>
        <h1 className="display text-5xl">
          {t("Draft")} <span className="text-gold-grad">{t("room")}</span>
        </h1>
      </div>
      <DraftRoom initial={result.data} />
    </div>
  );
}

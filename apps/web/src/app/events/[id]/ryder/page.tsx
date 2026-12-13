import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getRyderBoardView } from '@/actions/ryderBoard';
import RyderBoardLive from './RyderBoardLive';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function RyderBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireTourPlayer();
  const { id } = await params;
  const result = await getRyderBoardView(id);
  if (!result.ok) notFound();
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/events/${id}`} className="eyebrow inline-flex min-h-[44px] items-center text-silver-300">
          ← {result.data.eventName}
        </Link>
        <h1 className="display text-5xl">
          {t("Ryder")} <span className="text-gold-grad">{t("Cup")}</span>
        </h1>
      </div>
      <RyderBoardLive initial={result.data} />
    </div>
  );
}

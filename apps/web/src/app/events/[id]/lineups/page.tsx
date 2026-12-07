import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getLineupView } from '@/actions/ryderLineups';
import LineupRoom from './LineupRoom';

export const dynamic = 'force-dynamic';

export default async function LineupsPage({ params }: { params: Promise<{ id: string }> }) {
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
          Line<span className="text-gold-grad">ups</span>
        </h1>
      </div>
      <LineupRoom initial={result.data} />
    </div>
  );
}

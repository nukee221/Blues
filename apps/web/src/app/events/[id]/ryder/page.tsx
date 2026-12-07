import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { getRyderBoardView } from '@/actions/ryderBoard';
import RyderBoardLive from './RyderBoardLive';

export const dynamic = 'force-dynamic';

export default async function RyderBoardPage({ params }: { params: Promise<{ id: string }> }) {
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
          Ryder <span className="text-gold-grad">Cup</span>
        </h1>
      </div>
      <RyderBoardLive initial={result.data} />
    </div>
  );
}

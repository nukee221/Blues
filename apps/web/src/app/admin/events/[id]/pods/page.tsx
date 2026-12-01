import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { getPodsView } from '@/actions/pods';
import PodsAdmin from '@/components/PodsAdmin';

export const dynamic = 'force-dynamic';

export default async function AdminPodsPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  const result = await getPodsView(id);
  if (!result.ok) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/admin/events/${id}`} className="inline-flex min-h-[44px] items-center text-green-800">
        ← {result.data.eventName}
      </Link>
      <h1 className="text-2xl font-bold">Pods</h1>
      <p className="text-gray-600">
        Round robin: win 1, halve ½. Two tied players are split by their head-to-head match; other ties are yours to order ·{' '}
        <Link href={`/events/${id}/pods`} className="underline">player view</Link>
      </p>
      <PodsAdmin view={result.data} />
    </div>
  );
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadTrophyRoom, pageOptions } from '@/lib/trophyPage';
import { TrophyRoomView } from '@/components/TrophyCards';
import TrophyFilters from '@/components/TrophyFilters';

export const dynamic = 'force-dynamic';

/** Someone's trophy room (Batch 7 step 5). */
export default async function PlayerTrophiesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { only, under } = pageOptions(await searchParams);
  const admin = createAdminClient();
  const { data } = await admin.from('players').select('id, name').eq('id', id).maybeSingle();
  if (!data) notFound();
  const { room, places } = await loadTrophyRoom(admin, id, only, under);
  return (
    <div className="space-y-5">
      <Link href={`/players/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {data.name}</Link>
      <div>
        <p className="eyebrow text-gold-400">{data.name}</p>
        <h1 className="display text-4xl">Trophy room</h1>
      </div>
      <TrophyFilters path={`/players/${id}/trophies`} only={only} under={under} />
      <TrophyRoomView room={room} places={places} />
    </div>
  );
}

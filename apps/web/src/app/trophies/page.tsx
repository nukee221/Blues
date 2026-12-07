import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadTrophyRoom, pageOptions } from '@/lib/trophyPage';
import { momentsToAsk } from '@/lib/trophiesServer';
import { TrophyRoomView } from '@/components/TrophyCards';
import TrophyFilters from '@/components/TrophyFilters';
import SharePrompt from '@/components/SharePrompt';

export const dynamic = 'force-dynamic';

/** My trophy room (Batch 7 step 5): records, counts and streaks from tour and everyday rounds. */
export default async function TrophiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { player } = await requireUser();
  const { only, under } = pageOptions(await searchParams);
  const admin = createAdminClient();
  const { all, room, places } = await loadTrophyRoom(admin, player.id, only, under);
  const asks = await momentsToAsk(admin, player.id, all);
  return (
    <div className="space-y-5">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Records, counts and streaks</p>
        <h1 className="display text-4xl">Trophy room</h1>
      </div>
      <SharePrompt asks={asks.map(({ id, title, detail, roundKey }) => ({ id, title, detail, roundKey }))} />
      <Link href="/trophies/board" className="btn-red flex min-h-[56px] items-center justify-center">Records board</Link>
      <TrophyFilters path="/trophies" only={only} under={under} />
      <TrophyRoomView room={room} places={places} />
    </div>
  );
}

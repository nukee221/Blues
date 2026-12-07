import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadTrophyRoom, pageOptions } from '@/lib/trophyPage';
import { momentsToAsk } from '@/lib/trophiesServer';
import { TrophyRoomView } from '@/components/TrophyCards';
import TrophyFilters from '@/components/TrophyFilters';
import SharePrompt from '@/components/SharePrompt';
import { loadGoals } from '@/lib/goalsServer';
import { TrophyCard } from '@/components/TrophyCards';
import { formatShortDate } from '@/lib/time';

export const dynamic = 'force-dynamic';

/** My trophy room (Batch 7 step 5): records, counts and streaks from tour and everyday rounds. */
export default async function TrophiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { player } = await requireUser();
  const { only, under } = pageOptions(await searchParams);
  const admin = createAdminClient();
  const { all, room, places } = await loadTrophyRoom(admin, player.id, only, under);
  const [asks, goals] = await Promise.all([momentsToAsk(admin, player.id, all), loadGoals(admin, player)]);
  const reached = goals.goals.filter((g) => g.status === 'reached');
  return (
    <div className="space-y-5">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Records, counts and streaks</p>
        <h1 className="display text-4xl">Trophy room</h1>
      </div>
      <SharePrompt asks={[...asks.map(({ id, title, detail, roundKey }) => ({ id, title, detail, roundKey })), ...goals.asks]} />
      <Link href="/trophies/board" className="btn-red flex min-h-[56px] items-center justify-center">Records board</Link>
      <TrophyFilters path="/trophies" only={only} under={under} />
      {reached.length > 0 && (
        <section aria-label="Goals reached" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Goals reached (only you see these)</h2>
          <div className="grid grid-cols-2 gap-3">
            {reached.map((g) => <TrophyCard key={g.id} title="Goal reached" value={g.nowText} note={`${g.title}${g.achievedAt ? ` · ${formatShortDate(g.achievedAt.slice(0, 10))}` : ''}`} />)}
          </div>
        </section>
      )}
      <TrophyRoomView room={room} places={places} />
    </div>
  );
}

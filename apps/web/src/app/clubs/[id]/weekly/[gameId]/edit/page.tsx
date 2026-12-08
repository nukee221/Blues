import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { clubAccess, courseChoices, getWeeklyGame } from '@/lib/weeklyGameServer';
import WeeklyGameForm from '@/components/WeeklyGameForm';

export const dynamic = 'force-dynamic';

export default async function EditWeeklyGamePage({ params }: { params: Promise<{ id: string; gameId: string }> }) {
  const { player } = await requireUser();
  const { id, gameId } = await params;
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(gameId).success) notFound();
  const admin = createAdminClient();
  const access = await clubAccess(admin, id, player);
  const g = access ? await getWeeklyGame(admin, gameId) : null;
  if (!access || !g || g.clubId !== id || !g.active || (g.createdBy !== player.id && !access.isAdmin)) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/clubs/${id}/weekly/${g.id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {g.name}</Link>
      <h1 className="display text-4xl">Change the game</h1>
      <WeeklyGameForm clubId={id} courses={await courseChoices(admin)} game={g} />
    </div>
  );
}

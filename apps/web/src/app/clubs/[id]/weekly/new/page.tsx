import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { clubAccess, courseChoices } from '@/lib/weeklyGameServer';
import WeeklyGameForm from '@/components/WeeklyGameForm';

export const dynamic = 'force-dynamic';

export default async function NewWeeklyGamePage({ params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const admin = createAdminClient();
  const access = await clubAccess(admin, id, player);
  if (!access) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/clubs/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {access.club.name}</Link>
      <h1 className="display text-4xl">New weekly game</h1>
      <p className="text-silver-300">The same game every week on its day. Members sign up each week, play their round in the app, and one pot covers every group.</p>
      <WeeklyGameForm clubId={id} courses={await courseChoices(admin)} />
    </div>
  );
}

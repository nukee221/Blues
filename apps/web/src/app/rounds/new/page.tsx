import Link from 'next/link';
import { after } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { TOUR_TZ } from '@/lib/time';
import { finderCourses, locateCourses } from '@/lib/courseFinderServer';
import StartRoundForm from '@/components/StartRoundForm';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

export default async function NewRoundPage() {
  const t = await getT();
  const { player } = await requireUser();
  const admin = createAdminClient();
  const [courses, { data: people }] = await Promise.all([
    finderCourses(admin, player.id),
    player.on_tour ? admin.from('players').select('id, name').eq('on_tour', true).neq('id', player.id).order('name') : Promise.resolve({ data: [] }),
  ]);
  // Courses with no location or yards yet: look a few up after the page is sent (each course once a month at most).
  if (process.env.COURSE_LOCATE_OFF !== '1') after(() => locateCourses(createAdminClient(), 2).catch(() => undefined));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());
  const hi = (player as { handicap_index?: number | string | null }).handicap_index;
  return (
    <div className="space-y-4">
      <Link href="/rounds" className="inline-flex min-h-[44px] items-center text-silver-300">{t("← My rounds")}</Link>
      <h1 className="display text-4xl">{t("Start a round")}</h1>
      <StartRoundForm courses={courses} people={(people ?? []) as { id: string; name: string }[]} today={today} handicap={hi === null || hi === undefined ? null : Number(hi)} />
    </div>
  );
}

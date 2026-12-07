import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import WatchSwitch from '@/components/WatchSwitch';
import SpectatorList from '@/components/SpectatorList';
import { createAdminClient } from '@/lib/supabase/admin';
import { watchOpen } from '@/lib/watch';
import { originFromHeaders } from '@/lib/publicOrigin';
import { tourName } from '@/lib/brandServer';
import { RenameTourForm } from '@/components/RenameTourForm';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  await requireCommissioner();
  const supabase = await createServerClient();
  const { data: seasons } = await supabase.from('seasons').select('id, year').order('year', { ascending: false });
  const watchOn = await watchOpen();
  const adm = createAdminClient();
  const [{ data: sps }, { data: sf }] = await Promise.all([
    adm.from('spectators').select('id, name, email, created_at').order('created_at', { ascending: false }),
    adm.from('spectator_follows').select('spectator_id'),
  ]);
  const followCount = new Map<string, number>();
  for (const f of (sf ?? []) as { spectator_id: string }[]) followCount.set(f.spectator_id, (followCount.get(f.spectator_id) ?? 0) + 1);
  const spectators = ((sps ?? []) as { id: string; name: string; email: string }[]).map((x) => ({ ...x, follows: followCount.get(x.id) ?? 0 }));
  const tour = await tourName(adm);
  const origin = originFromHeaders(await headers(), 'http://localhost:3000');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Admin</h1>
      <Link href="/admin/courses" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Courses
      </Link>
      <Link href="/admin/events" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Events
      </Link>
      <Link href="/admin/players" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Players
      </Link>
      <Link href="/admin/pace" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Pace by player
      </Link>
      <Link href="/admin/import" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Import past events
      </Link>
      <Link href="/admin/export" className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
        Download records
      </Link>
      {((seasons ?? []) as { id: string; year: number }[]).map((s) => (
        <Link key={s.id} href={`/admin/seasons/${s.id}/points`} className="flex min-h-[44px] items-center rounded border px-4 font-semibold">
          {s.year} points &amp; finalize
        </Link>
      ))}
      {tour && <RenameTourForm name={tour} />}
      <WatchSwitch on={watchOn} url={`${origin}/watch`} />
      <SpectatorList spectators={spectators} />
    </div>
  );
}

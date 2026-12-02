import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import ImportSquabbit from './ImportSquabbit';
import RemoveImport from './RemoveImport';
import AddSeason from './AddSeason';

export const dynamic = 'force-dynamic';

/** Commissioner: bring past seasons' events in from Squabbit exports. */
export default async function ImportPage() {
  await requireCommissioner();
  const admin = createAdminClient();
  const [{ data: seasons }, { data: imported }] = await Promise.all([
    admin.from('seasons').select('id, year').order('year', { ascending: false }),
    admin.from('events').select('id, name, status, seasons(year), rounds(play_date)').not('source', 'is', null),
  ]);
  const list = ((imported ?? []) as unknown as { id: string; name: string; status: string; seasons: { year: number } | null; rounds: { play_date: string | null }[] }[])
    .map((e) => ({ ...e, date: e.rounds.map((r) => r.play_date).filter((d): d is string => !!d).sort()[0] ?? '' }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="space-y-5">
      <Link href="/admin" className="inline-flex min-h-[44px] items-center text-green-800">← Admin</Link>
      <h1 className="text-2xl font-bold">Import past events</h1>
      <p className="text-gray-700">From Squabbit: open the tournament, export the scorecards (CSV), and choose the file here. Stroke play, team events (best ball, shamble, scramble, alternate shot, team quota, LIV), match play and the Ryder Cup import from the file. A past Hackers Cup, or an event with no file (like the 2023 Masters), from your own sheet: choose “My own sheet”.</p>
      <AddSeason years={((seasons ?? []) as { year: number }[]).map((s) => s.year).sort()} />
      <ImportSquabbit seasons={(seasons ?? []) as { id: string; year: number }[]} />
      <section aria-labelledby="imported-h" className="space-y-2">
        <h2 id="imported-h" className="text-lg font-bold">Imported so far ({list.length})</h2>
        {list.length === 0 ? <p className="text-sm text-gray-600">None yet.</p> : (
          <ul className="divide-y rounded border">
            {list.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 p-3">
                <Link href={`/admin/events/${e.id}`} className="min-w-0">
                  <span className="block truncate font-semibold">{e.name}</span>
                  <span className="text-xs text-gray-600">{e.seasons?.year ?? '–'} season · {e.date || 'no date'} · {e.status === 'final' ? 'final' : 'in progress'}</span>
                </Link>
                <RemoveImport eventId={e.id} name={e.name} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

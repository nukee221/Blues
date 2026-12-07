import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { TOUR_TZ } from '@/lib/time';
import StartRoundForm from '@/components/StartRoundForm';

export const dynamic = 'force-dynamic';

export default async function NewRoundPage() {
  const { player } = await requireUser();
  const admin = createAdminClient();
  const [{ data: courses }, { data: people }] = await Promise.all([
    admin.from('courses').select('id, name, tees(id, name, par, holes(number))').order('name'),
    player.on_tour ? admin.from('players').select('id, name').eq('on_tour', true).neq('id', player.id).order('name') : Promise.resolve({ data: [] }),
  ]);
  const list = ((courses ?? []) as { id: string; name: string; tees: { id: string; name: string; par: number; holes: { number: number }[] }[] }[])
    .filter((c) => c.tees.some((t) => t.holes.length))
    .map((c) => ({ id: c.id, name: c.name, tees: c.tees.filter((t) => t.holes.length).map((t) => ({ id: t.id, name: t.name, par: t.par, holes: t.holes.length })) }));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());
  return (
    <div className="space-y-4">
      <Link href="/rounds" className="inline-flex min-h-[44px] items-center text-silver-300">← My rounds</Link>
      <h1 className="display text-4xl">Start a round</h1>
      <StartRoundForm courses={list} people={(people ?? []) as { id: string; name: string }[]} today={today} />
      <p className="text-sm text-silver-300">Course not listed? Ask a commissioner to add it.</p>
    </div>
  );
}

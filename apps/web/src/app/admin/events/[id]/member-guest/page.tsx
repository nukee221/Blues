import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import MemberGuestAdmin from '@/components/MemberGuestAdmin';
import { eventMemberGuest, mgEligible, mgSettings } from '@/lib/memberGuest';

export const dynamic = 'force-dynamic';

export default async function MemberGuestPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: event } = await admin.from('events').select('id, name, status, format, scoring, team_size, handicap_mode, rounds(id, round_number, tee_id, holes_counted, cancelled_at, kind)').eq('id', id).maybeSingle();
  if (!event || !mgEligible(event)) notFound();
  const settings = await mgSettings(admin, id);
  if (!settings) return <p>Member/guest needs the 0056 database update first.</p>;
  const rounds = ((event.rounds ?? []) as { id: string; round_number: number; tee_id: string | null; holes_counted: number[] | null; cancelled_at: string | null; kind: string }[]).filter((r) => r.kind === 'stroke');
  const view = await eventMemberGuest(admin, { id, status: event.status as string, handicap_mode: event.handicap_mode as string | null }, settings, rounds);
  return (
    <div className="space-y-4">
      <Link href={`/admin/events/${id}`} className="inline-flex min-h-[44px] items-center text-green-800">← {event.name}</Link>
      <h1 className="text-2xl font-bold">Member/guest</h1>
      <MemberGuestAdmin eventId={id} settings={settings} teams={view.teams} matchCount={view.matches.length}
        leaders={view.tables.map((t) => ({ flight: t.flight, teamId: t.rows[0] && t.rows[0].played > 0 ? t.rows[0].teamId : null }))} />
      <Link href={`/events/${id}`} className="inline-flex min-h-[44px] items-center font-semibold text-green-800 underline">See the matches and tables on the event page</Link>
    </div>
  );
}

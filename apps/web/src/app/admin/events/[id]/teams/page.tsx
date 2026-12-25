import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/allRows';
import TeamsEditor from '@/components/TeamsEditor';

export const dynamic = 'force-dynamic';

export default async function TeamsPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const [{ data: event }, { data: regs }, { data: teams }, { data: picks }] = await Promise.all([
    admin.from('events').select('id, name, status, team_size, partner_choice, season_id').eq('id', id).maybeSingle(),
    admin.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered'),
    admin.from('teams').select('id, name, sort_order, team_members(player_id)').eq('event_id', id).order('sort_order'),
    admin.from('partner_requests').select('player_id, partner_id').eq('event_id', id),
  ]);
  if (!event) notFound();
  const ids = (regs ?? []).map((r) => r.player_id as string);
  const { data: players } = ids.length
    ? await admin.from('players').select('id, name, handicap_index').in('id', ids).order('name')
    : { data: [] as { id: string; name: string; handicap_index: number | null }[] };
  // "By season standings": each player's season points so far (final events of this season, this one left out).
  const { data: done } = await admin.from('events').select('id').eq('season_id', event.season_id as string).eq('status', 'final').neq('id', id);
  const doneIds = ((done ?? []) as { id: string }[]).map((e) => e.id);
  const aw = doneIds.length && ids.length ? await allRows((a, b) => admin.from('points_awards').select('player_id, points').in('event_id', doneIds).in('player_id', ids).order('id').range(a, b)) : [];
  const seasonPts = new Map<string, number>();
  for (const a of aw as { player_id: string; points: unknown }[]) seasonPts.set(a.player_id, Math.round(((seasonPts.get(a.player_id) ?? 0) + Number(a.points)) * 100) / 100);
  return (
    <div className="space-y-4">
      <Link href={`/admin/events/${id}`} className="inline-flex min-h-[44px] items-center text-green-800">
        ← {event.name}
      </Link>
      <h1 className="text-2xl font-bold">Teams</h1>
      <TeamsEditor
        eventId={id}
        locked={event.status === 'final'}
        partnerChoice={event.partner_choice === true}
        picks={(picks ?? []).map((p) => ({ player: p.player_id as string, partner: p.partner_id as string }))}
        initialSize={(event.team_size as 2 | 3 | 4 | null) ?? 2}
        players={(players ?? []).map((p) => ({ id: p.id, name: p.name, index: p.handicap_index === null ? null : Number(p.handicap_index), points: seasonPts.get(p.id) ?? null }))}
        initialTeams={((teams ?? []) as { name: string; team_members: { player_id: string }[] }[]).map((t) => ({
          name: t.name,
          playerIds: t.team_members.map((m) => m.player_id),
        }))}
      />
    </div>
  );
}

import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import PlayersAdmin, { type PlayerListItem } from '@/components/PlayersAdmin';

export const dynamic = 'force-dynamic';

export default async function PlayersPage() {
  await requireCommissioner();
  // Admin client: other players' emails are not readable via RLS. Safe because commissioner is verified above.
  const { data, error } = await createAdminClient()
    .from('players')
    .select('id, name, email, handicap_index, handicap_source, is_commissioner')
    .eq('on_tour', true)
    .order('name');
  if (error) throw new Error(error.message);
  // People who signed up on their own (0064): not on the roster; inviting them comes in Batch 7 step 1b.
  const { count: selfSignups } = await createAdminClient().from('players').select('id', { count: 'exact', head: true }).eq('on_tour', false);
  const players = ((data ?? []) as (Omit<PlayerListItem, 'handicap_index'> & { handicap_index: number | string | null })[]).map(
    (p) => ({ ...p, handicap_index: p.handicap_index === null ? null : Number(p.handicap_index) }),
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Players</h1>
      <PlayersAdmin players={players} />
      {!!selfSignups && (
        <p className="text-sm text-gray-600" data-testid="self-signups">
          {selfSignups} {selfSignups === 1 ? 'person has' : 'people have'} signed up on their own and {selfSignups === 1 ? 'is' : 'are'} not on the roster.
        </p>
      )}
    </div>
  );
}

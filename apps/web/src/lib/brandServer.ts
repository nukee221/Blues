import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { PlayerRow } from '@/lib/auth';
import { CLUBS_TAG, remember } from '@/lib/remember';

type Admin = ReturnType<typeof createAdminClient>;

async function readTourName(admin: Admin): Promise<string | null> {
  const { data } = await admin.from('clubs').select('name').eq('is_tour', true).maybeSingle();
  return (data?.name as string | undefined) ?? null;
}

async function readFirstClub(admin: Admin, playerId: string): Promise<string | null> {
  const { data } = await admin
    .from('club_members')
    .select('created_at, clubs!inner(name, status)')
    .eq('player_id', playerId)
    .eq('status', 'active')
    .eq('clubs.status', 'active')
    .order('created_at')
    .limit(1);
  const row = (data ?? [])[0] as { clubs: { name: string } | { name: string }[] } | undefined;
  if (!row) return null;
  const c = Array.isArray(row.clubs) ? row.clubs[0] : row.clubs;
  return c?.name ?? null;
}

/** The tour's name, remembered for a few minutes (a rename clears it: clubsChanged). */
export async function tourName(admin: Admin): Promise<string | null> {
  return remember(() => readTourName(createAdminClient()), 'tour-name', [CLUBS_TAG], () => readTourName(admin))();
}

/** The name at the top for a signed-in person: their tour, else the first club they joined, else none (Golf Format Club). */
export async function clubNameFor(admin: Admin, player: PlayerRow): Promise<string | null> {
  if (player.on_tour) return tourName(admin);
  return remember((id: string) => readFirstClub(createAdminClient(), id), 'first-club', [CLUBS_TAG], (id: string) => readFirstClub(admin, id))(player.id);
}

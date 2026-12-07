import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { PlayerRow } from '@/lib/auth';

type Admin = ReturnType<typeof createAdminClient>;

export async function tourName(admin: Admin): Promise<string | null> {
  const { data } = await admin.from('clubs').select('name').eq('is_tour', true).maybeSingle();
  return (data?.name as string | undefined) ?? null;
}

/** The name at the top for a signed-in person: their tour, else the first club they joined, else none (Golf Format Club). */
export async function clubNameFor(admin: Admin, player: PlayerRow): Promise<string | null> {
  if (player.on_tour) return tourName(admin);
  const { data } = await admin
    .from('club_members')
    .select('created_at, clubs!inner(name, status)')
    .eq('player_id', player.id)
    .eq('status', 'active')
    .eq('clubs.status', 'active')
    .order('created_at')
    .limit(1);
  const row = (data ?? [])[0] as { clubs: { name: string } | { name: string }[] } | undefined;
  if (!row) return null;
  const c = Array.isArray(row.clubs) ? row.clubs[0] : row.clubs;
  return c?.name ?? null;
}

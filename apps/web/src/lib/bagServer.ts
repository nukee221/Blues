import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bagOf, clubYards, type ClubYards } from '@/lib/bag';

export type MyBag = { bag: ReturnType<typeof bagOf>; bagSet: boolean; saved: unknown; index: number | null; yardsOn: boolean };

/** My bag, my typed club yards and my index; before 0094 (no club_yards column) without the yards; before 0088, a typical bag. */
export async function readMyBag(admin: SupabaseClient, playerId: string): Promise<MyBag> {
  const q = (cols: string) => admin.from('players').select(cols).eq('id', playerId).maybeSingle();
  let r = await q('bag, club_yards, handicap_index');
  let yardsOn = true;
  if (r.error) { r = await q('bag, handicap_index'); yardsOn = false; }
  if (r.error) r = await q('handicap_index');
  const row = (r.error ? null : r.data) as { bag?: unknown; club_yards?: unknown; handicap_index?: number | string | null } | null;
  const index = row?.handicap_index == null ? null : Number(row.handicap_index);
  return { bag: bagOf(row?.bag), bagSet: Array.isArray(row?.bag), saved: row?.club_yards ?? null, index: Number.isFinite(index) ? index : null, yardsOn };
}

/** The yards the club suggestions use: mine, the rest guessed from my index. */
export async function myClubYards(admin: SupabaseClient, playerId: string): Promise<ClubYards> {
  const b = await readMyBag(admin, playerId);
  return clubYards(b.bag, b.saved, b.index);
}

import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TeeInfo } from '@hgt/scoring';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { COURSES_TAG, remember } from '@/lib/remember';

async function readTee(teeId: string, supabase: SupabaseClient): Promise<TeeInfo> {
  const { data: tee, error } = await supabase
    .from('tees')
    .select('rating, slope, par, holes(number, par, stroke_index)')
    .eq('id', teeId)
    .single();
  if (error || !tee) throw new Error(`Tee not found: ${teeId}`);
  const holes = (tee.holes as { number: number; par: number; stroke_index: number }[])
    .map((h) => ({ number: h.number, par: h.par, strokeIndex: h.stroke_index }))
    .sort((a, b) => a.number - b.number);
  return { rating: Number(tee.rating), slope: tee.slope, par: tee.par, holes };
}

/**
 * Rating/slope/par and the 18 holes (sorted by number) for a tee, remembered for a few minutes (lib/remember; a course
 * save clears it). Tee data isn't private, so the remembered copy is read with the service role. Outside Next (unit
 * tests) it reads with the given client, or the signed-in user's.
 */
export async function getTeeInfo(teeId: string, client?: SupabaseClient): Promise<TeeInfo> {
  return remember((id: string) => readTee(id, createAdminClient()), 'tee-info', [COURSES_TAG], async (id: string) => readTee(id, client ?? (await createServerClient())))(teeId);
}

import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoredTee } from '@/lib/golfCoreParse';

/**
 * A course's tees as stored, each with why it is protected: a tee used by a tour round with a signed card or in a
 * final event, or by a finished everyday round. Past scores and the league handicap read the live tee, so a protected
 * tee's rating, slope, par and stroke index never change; only missing yards may be filled.
 */
export async function storedTees(admin: SupabaseClient, courseId: string): Promise<StoredTee[]> {
  const { data: tees } = await admin.from('tees').select('id, name, rating, slope, par, yards, holes(number, par, stroke_index, yards)').eq('course_id', courseId).order('name');
  const list = (tees ?? []) as { id: string; name: string; rating: number | string; slope: number; par: number; yards: number | null; holes: { number: number; par: number; stroke_index: number; yards: number | null }[] }[];
  const ids = list.map((t) => t.id);
  const why = new Map<string, string>();
  if (ids.length) {
    const { data: rounds } = await admin.from('rounds').select('id, tee_id, events(status), groups(locked, signed_at)').in('tee_id', ids);
    for (const r of (rounds ?? []) as unknown as { tee_id: string; events: { status: string } | null; groups: { locked: boolean; signed_at: string | null }[] }[]) {
      if (r.events?.status === 'final') why.set(r.tee_id, 'Used in a final tour event');
      else if (r.groups.some((g) => g.locked || g.signed_at)) why.set(r.tee_id, why.get(r.tee_id) ?? 'Used on a signed tour card');
    }
    const { data: casual } = await admin.from('casual_rounds').select('tee_id').in('tee_id', ids).not('finished_at', 'is', null);
    for (const c of (casual ?? []) as { tee_id: string }[]) if (!why.has(c.tee_id)) why.set(c.tee_id, 'Used in a finished everyday round');
  }
  return list.map((t) => ({
    id: t.id, name: t.name, rating: Number(t.rating), slope: t.slope, par: t.par, yards: t.yards ?? null,
    holes: [...t.holes].sort((a, b) => a.number - b.number).map((h) => ({ number: h.number, par: h.par, strokeIndex: h.stroke_index, yards: h.yards ?? null })),
    protectedBy: why.get(t.id) ?? null,
  }));
}

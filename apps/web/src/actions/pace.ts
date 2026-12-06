'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { toResult, type ActionResult } from '@/lib/actionResult';

/** Commissioner: the event's target time for 18 holes, in minutes. Logged. */
export async function setPace(eventId: string, minutes: number): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const m = z.number().int().min(120).max(420).parse(minutes);
    const admin = createAdminClient();
    const { data: before } = await admin.from('events').select('pace_minutes').eq('id', id).maybeSingle();
    const { error } = await admin.from('events').update({ pace_minutes: m }).eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { pace_minutes: before?.pace_minutes ?? null }, after: { pace_minutes: m } });
    return null;
  });
}

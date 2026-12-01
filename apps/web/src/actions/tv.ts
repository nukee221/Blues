'use server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/** Commissioner: make (or replace) the event's private TV link token; null turns the link off. Logged. */
export async function setTvLink(eventId: string, on: boolean): Promise<ActionResult<{ token: string | null }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    const token = on ? randomBytes(24).toString('base64url') : null;
    const { error: uErr } = token
      ? await admin.from('tv_links').upsert({ event_id: id, token, created_at: new Date().toISOString() })
      : await admin.from('tv_links').delete().eq('event_id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: null, after: { tv_link: on ? 'new' : 'off' } });
    return { token };
  });
}

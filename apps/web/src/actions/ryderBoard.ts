'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { loadRyderBoard, type RyderBoard } from '@/lib/ryderBoard';

const uuid = z.string().uuid('Invalid id');

export type RyderBoardView = RyderBoard & { eventId: string; eventName: string; eventStatus: string; names: Record<string, string>; isCommissioner: boolean };

/** The live Ryder Cup board (signed-in user's client: drafts are not_found). */
export async function getRyderBoardView(eventId: string): Promise<ActionResult<RyderBoardView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const supabase = await createServerClient();
    const { data: ev, error } = await supabase.from('events').select('id, name, status, format').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.format !== 'ryder_cup') throw new ActionError(ACT.invalid, 'This is not a Ryder Cup');
    const board = await loadRyderBoard(supabase, id);
    const ids = [...new Set(board.teeTimes.flatMap((t) => [...t.lineup.red, ...t.lineup.blue]))];
    const { data: people } = ids.length ? await supabase.from('public_players').select('id, name').in('id', ids) : { data: [] };
    const names: Record<string, string> = {};
    for (const p of (people ?? []) as { id: string; name: string }[]) names[p.id] = p.name;
    return { ...board, eventId: id, eventName: ev.name as string, eventStatus: ev.status as string, names, isCommissioner: player.is_commissioner === true };
  });
}

/** Commissioner: the chipping playoff's winner when the cup ends level (null clears it). Logged. */
export async function setPlayoffWinner(eventId: string, team: 'red' | 'blue' | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const t = z.enum(['red', 'blue']).nullable().parse(team);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, format, rc_playoff_winner').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.format !== 'ryder_cup') throw new ActionError(ACT.notFound, 'Ryder Cup not found');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'This event is final; reopen it to change the playoff');
    if (t !== null) {
      const board = await loadRyderBoard(admin, id);
      if (!board.tied) throw new ActionError(ACT.invalid, 'A playoff is only for a tie after every match');
    }
    const { error: uErr } = await admin.from('events').update({ rc_playoff_winner: t }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { rc_playoff_winner: ev.rc_playoff_winner }, after: { rc_playoff_winner: t } });
    return null;
  });
}

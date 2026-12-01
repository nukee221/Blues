'use server';
import { z } from 'zod';
import { playingHandicap } from '@hgt/scoring';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getTeeInfo } from '@/lib/courses';

const uuid = z.string().uuid('Invalid id');
const indexSchema = z.number({ error: 'Enter a handicap index' }).min(-10, 'Index must be between +10 and 54').max(54, 'Index must be between +10 and 54');
const reasonSchema = z.string().trim().min(1, 'Give a reason (it is logged)').max(200, 'Reason is too long');

/**
 * Commissioner: the handicap index `playerId` plays off in this event (null clears it, back to their
 * own index), with a reason. Logged in audit_log. The player's cards in this event that already hold a
 * locked-in handicap and are not signed are recalculated (each round's tee, the event's allowance and
 * basis); signed cards stay as they are. Returns how many cards changed.
 */
export async function setHandicapOverride(eventId: string, playerId: string, index: number | null, reason: string): Promise<ActionResult<{ cards: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const pid = uuid.parse(playerId);
    const idx = index === null ? null : Math.round(indexSchema.parse(index) * 10) / 10;
    const why = reasonSchema.parse(reason);
    const admin = createAdminClient();
    const { data: ev, error } = await admin.from('events').select('id, status, allowance_pct, handicap_basis').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.status === 'final') throw new ActionError(ACT.eventFinal, 'This event is final; reopen it to change a handicap');
    const { data: who, error: pErr } = await admin.from('players').select('id, name, handicap_index').eq('id', pid).maybeSingle();
    if (pErr) throw new Error(pErr.message);
    if (!who) throw new ActionError(ACT.notFound, 'Player not found');

    const { data: before } = await admin.from('handicap_overrides').select('handicap_index, reason').eq('event_id', id).eq('player_id', pid).maybeSingle();
    if (idx === null) {
      const { error: dErr } = await admin.from('handicap_overrides').delete().eq('event_id', id).eq('player_id', pid);
      if (dErr) throw new Error(dErr.message);
    } else {
      const { error: uErr } = await admin
        .from('handicap_overrides')
        .upsert({ event_id: id, player_id: pid, handicap_index: idx, reason: why, set_by: player.id, updated_at: new Date().toISOString() });
      if (uErr) throw new Error(uErr.message);
    }

    // Unsigned cards of this event that already locked in the player's handicap.
    const use = idx ?? (who.handicap_index == null ? null : Number(who.handicap_index));
    const { data: rounds, error: rErr } = await admin.from('rounds').select('id, tee_id').eq('event_id', id);
    if (rErr) throw new Error(rErr.message);
    const teeOf = new Map(((rounds ?? []) as { id: string; tee_id: string }[]).map((r) => [r.id, r.tee_id]));
    let cards = 0;
    if (teeOf.size) {
      const { data: groups, error: gErr } = await admin.from('groups').select('id, round_id').in('round_id', [...teeOf.keys()]).eq('locked', false);
      if (gErr) throw new Error(gErr.message);
      const roundOf = new Map(((groups ?? []) as { id: string; round_id: string }[]).map((g) => [g.id, g.round_id]));
      if (roundOf.size) {
        const { data: gps, error: gpErr } = await admin
          .from('group_players')
          .select('id, group_id, index_snapshot, playing_handicap')
          .eq('player_id', pid)
          .in('group_id', [...roundOf.keys()]);
        if (gpErr) throw new Error(gpErr.message);
        for (const gp of (gps ?? []) as { id: string; group_id: string; index_snapshot: number | null; playing_handicap: number | null }[]) {
          if (gp.index_snapshot == null && gp.playing_handicap == null) continue; // not locked in yet: the tee sheet will use the override
          const tee = await getTeeInfo(teeOf.get(roundOf.get(gp.group_id)!)!, admin);
          const playing = use == null ? null : playingHandicap(use, tee, ev.allowance_pct, ev.handicap_basis);
          const { error: wErr } = await admin.from('group_players').update({ index_snapshot: use, playing_handicap: playing }).eq('id', gp.id);
          if (wErr) throw new Error(wErr.message);
          cards += 1;
        }
      }
    }

    const { error: aErr } = await admin.from('audit_log').insert({
      actor_player_id: player.id,
      entity: 'handicap_override',
      entity_id: id,
      before: before ? { player_id: pid, ...before } : { player_id: pid, handicap_index: null },
      after: { player_id: pid, handicap_index: idx, reason: why, cards_updated: cards },
    });
    if (aErr) throw new Error(aErr.message);
    return { cards };
  });
}

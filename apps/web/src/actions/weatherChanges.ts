'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { formatRoundDate, formatTeeTime } from '@/lib/time';
import { getTeeInfo } from '@/lib/courses';
import { assignCode } from '@/lib/groupCode';
import { audit, eventOf, reasonSchema, roundOf, tell, type Admin } from '@/lib/eventChangeCore';
import { allRows } from '@/lib/allRows';
import { holesLabel } from '@/lib/roundHoles';

/**
 * Weather and injuries (Batch 4 step 7b, 0043). The commissioner decides each time:
 *  - shortenRound: a rain-shortened round counts only some holes (front 9, back 9, the holes everyone finished);
 *  - replayRound: start the round over (scores cleared), on a new date or TBA;
 *  - setPlaySuspended: stop score entry during a storm; on resume each group finishes from where it stopped;
 *  - withdrawPlayer: out mid-event (injury), with no points or last-place points;
 *  - addMakeupGroup: players who play the round on another day, in a group of their own.
 * The existing "Cancel round" (0042) drops a round.
 */

const id = z.string().uuid();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Times look like 07:30');

async function notFinal(admin: Admin, eventId: string) {
  const ev = await eventOf(admin, eventId);
  if (ev.status === 'final') throw new ActionError(ACT.wrongStatus, 'Reopen the event first');
  return ev;
}
async function groupsOf(admin: Admin, roundId: string) {
  const { data, error } = await admin.from('groups').select('id, locked, signed_at').eq('round_id', roundId);
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; locked: boolean; signed_at: string | null }[];
}

/** Count only `holes` of the round (null: every hole again). Every player still in must have them all; the cards are then locked. */
export async function shortenRound(roundId: string, holes: number[] | null, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const ev = await notFinal(admin, r.event_id);
    if (r.kind !== 'stroke') throw new ActionError(ACT.invalid, 'Only a stroke round can be shortened');
    const tee = await getTeeInfo(r.tee_id, admin);
    const all = tee.holes.map((h) => h.number);
    let list: number[] | null = null;
    if (holes !== null) {
      list = [...new Set(z.array(z.number().int()).min(1, 'Pick the holes that count').parse(holes))].sort((a, b) => a - b);
      if (list.some((h) => !all.includes(h))) throw new ActionError(ACT.invalid, 'Those holes are not on this course');
      if (list.length === all.length) list = null;
    }
    const groups = await groupsOf(admin, r.id);
    if (list) {
      const gids = groups.map((g) => g.id);
      const [{ data: gp }, sc] = gids.length
        ? await Promise.all([
            admin.from('group_players').select('group_id, player_id, withdrawn').in('group_id', gids),
            allRows((a, b) => admin.from('scores').select('player_id, hole, gross').in('group_id', gids).lte('hole', 18).order('id').range(a, b)),
          ])
        : [{ data: [] }, []];
      const has = new Set((sc as { player_id: string; hole: number; gross: number | null }[]).filter((s) => s.gross !== null).map((s) => `${s.player_id}:${s.hole}`));
      const short = ((gp ?? []) as { player_id: string; withdrawn: boolean }[]).filter((m) => !m.withdrawn && list!.some((h) => !has.has(`${m.player_id}:${h}`)));
      if (short.length) throw new ActionError(ACT.invalid, `${short.length} player${short.length === 1 ? ' is' : 's are'} missing a score on those holes: enter it on the score sheet, or pick fewer holes`);
    }
    const note = list ? `Shortened: ${holesLabel(list)} count` : null;
    const { error } = await admin.from('rounds').update({ holes_counted: list, suspended_at: null, change_note: note ? `${note}${why ? ` (${why})` : ''}` : null }).eq('id', r.id);
    if (error) throw new Error(error.message);
    if (list) {
      // The round is over: lock the open cards (the commissioner's decision stands in for the signatures).
      const open = groups.filter((g) => !g.locked).map((g) => g.id);
      if (open.length) {
        const { error: lErr } = await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).in('id', open);
        if (lErr) throw new Error(lErr.message);
      }
    }
    await audit(admin, player.id, 'round', r.id, { holes_counted: r.holes_counted }, { action: 'shorten_round', holes_counted: list, reason: why });
    if (notify) await tell(admin, ev, list ? `Round ${r.round_number} is shortened: ${holesLabel(list)} count` : `Round ${r.round_number} counts all ${all.length} holes again`, why);
    return null;
  });
}

/** Start the round over: every score of the round is cleared and the cards reopened; a new date, or TBA (null). */
export async function replayRound(roundId: string, date: string | null, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const d = date === null ? null : dateSchema.parse(date);
    const ev = await notFinal(admin, r.event_id);
    if (r.kind !== 'stroke') throw new ActionError(ACT.invalid, 'Only a stroke round can be replayed');
    const gids = (await groupsOf(admin, r.id)).map((g) => g.id);
    if (gids.length) {
      // Unlock first: the score guard refuses changes on a locked card.
      for (const step of [
        () => admin.from('groups').update({ locked: false, signed_at: null }).in('id', gids),
        () => admin.from('signatures').delete().in('group_id', gids),
        () => admin.from('scores').delete().in('group_id', gids),
        () => admin.from('ctp_marks').delete().in('group_id', gids),
      ]) {
        const { error } = await step();
        if (error) throw new Error(error.message);
      }
    }
    const note = `Replay${d ? ` on ${formatRoundDate(d)}` : ': new date to be announced'}`;
    const { error } = await admin.from('rounds').update({ play_date: d, holes_counted: null, suspended_at: null, change_note: why ? `${note} (${why})` : note }).eq('id', r.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'round', r.id, { play_date: r.play_date }, { action: 'replay_round', play_date: d, reason: why });
    if (notify) await tell(admin, ev, `Round ${r.round_number} will be replayed${d ? ` on ${formatRoundDate(d)}` : ', new date to be announced'}; its scores are cleared`, why);
    return null;
  });
}

/** Suspend play (storm) or resume it; on resume, optionally the day play picks up again. */
export async function setPlaySuspended(roundId: string, suspended: boolean, reason?: string, notify = true, resumeDate?: string | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const ev = await notFinal(admin, r.event_id);
    const d = resumeDate ? dateSchema.parse(resumeDate) : null;
    const note = suspended ? 'Play suspended' : `Play resumes${d ? ` ${formatRoundDate(d)}` : ''}: each group finishes from where it stopped`;
    const patch: Record<string, unknown> = { suspended_at: suspended ? new Date().toISOString() : null, change_note: why ? `${note} (${why})` : note };
    if (!suspended && d) patch.play_date = d;
    const { error } = await admin.from('rounds').update(patch).eq('id', r.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'round', r.id, { suspended_at: r.suspended_at, play_date: r.play_date }, { action: suspended ? 'suspend_play' : 'resume_play', play_date: d, reason: why });
    if (notify) await tell(admin, ev, suspended ? `Round ${r.round_number}: play is suspended. Stop where you are and keep your scores` : `Round ${r.round_number}: ${note.toLowerCase()}`, why);
    return null;
  });
}

const wdSchema = z.enum(['none', 'last']).nullable();

/** Withdraw a player mid-event (injury): out of his open cards; 'none' = no points, 'last' = last-place points. Null brings him back. */
export async function withdrawPlayer(eventId: string, playerId: string, points: 'none' | 'last' | null, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const ev = await notFinal(admin, id.parse(eventId));
    const pid = id.parse(playerId);
    const pts = wdSchema.parse(points);
    const why = reasonSchema.parse(reason);
    const { data: reg } = await admin.from('registrations').select('id, wd_points').eq('event_id', ev.id).eq('player_id', pid).maybeSingle();
    if (!reg) throw new ActionError(ACT.notFound, 'That player is not in this event');
    const { data: rounds } = await admin.from('rounds').select('id').eq('event_id', ev.id);
    const rids = ((rounds ?? []) as { id: string }[]).map((x) => x.id);
    const { data: groups } = rids.length ? await admin.from('groups').select('id, locked, signed_at').in('round_id', rids) : { data: [] };
    const open = ((groups ?? []) as { id: string; locked: boolean; signed_at: string | null }[]).filter((g) => !g.locked && !g.signed_at).map((g) => g.id);
    if (open.length) {
      const { error } = await admin.from('group_players').update({ withdrawn: pts !== null }).eq('player_id', pid).in('group_id', open);
      if (error) throw new Error(error.message);
    }
    const { error } = await admin.from('registrations').update({ wd_points: pts, wd_note: pts ? why || null : null }).eq('id', (reg as { id: string }).id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'registration', (reg as { id: string }).id, { wd_points: (reg as { wd_points: string | null }).wd_points }, { action: pts ? 'withdraw_player' : 'return_player', wd_points: pts, reason: why });
    if (notify) {
      const { data: p } = await admin.from('players').select('name').eq('id', pid).maybeSingle();
      const name = (p as { name: string } | null)?.name ?? 'A player';
      await tell(admin, ev, pts ? `${name} has withdrawn${pts === 'last' ? ' (keeps last-place points)' : ''}` : `${name} is back in`, why, undefined, true);
    }
    return null;
  });
}

/** Players who play the round on another day: moved out of their (unplayed) groups into a make-up group with its own date and time. */
export async function addMakeupGroup(roundId: string, playerIds: string[], date: string, time: string | null, reason?: string, notify = true): Promise<ActionResult<{ groupId: string }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const ev = await notFinal(admin, r.event_id);
    const ids = [...new Set(z.array(id).min(1, 'Pick the players').max(4, 'Up to 4 players in a make-up group').parse(playerIds))];
    const d = dateSchema.parse(date);
    const t = time ? timeSchema.parse(time) : null;
    const groups = await groupsOf(admin, r.id);
    const gids = groups.map((g) => g.id);
    const { data: gp } = gids.length ? await admin.from('group_players').select('id, group_id, player_id, playing_handicap, index_snapshot').in('group_id', gids).in('player_id', ids) : { data: [] };
    const rows = (gp ?? []) as { id: string; group_id: string; player_id: string; playing_handicap: number | null; index_snapshot: number | null }[];
    if (rows.length !== ids.length) throw new ActionError(ACT.invalid, 'Each player must be in a group of this round');
    const { count } = await admin.from('scores').select('id', { count: 'exact', head: true }).in('group_id', gids).in('player_id', ids);
    if ((count ?? 0) > 0) throw new ActionError(ACT.invalid, 'A player already has scores in this round: use the score sheet instead');
    const lockedIds = new Set(groups.filter((g) => g.locked || g.signed_at).map((g) => g.id));
    if (rows.some((m) => lockedIds.has(m.group_id))) throw new ActionError(ACT.invalid, "A player's card is already signed");

    const { data: g, error: gErr } = await admin.from('groups').insert({ round_id: r.id, tee_time: t, play_date: d }).select('id').single();
    if (gErr) throw new Error(gErr.message);
    const gid = (g as { id: string }).id;
    const { error: dErr } = await admin.from('group_players').delete().in('id', rows.map((m) => m.id));
    if (dErr) throw new Error(dErr.message);
    const { error: iErr } = await admin.from('group_players').insert(rows.map((m) => ({ group_id: gid, player_id: m.player_id, playing_handicap: m.playing_handicap, index_snapshot: m.index_snapshot })));
    if (iErr) throw new Error(iErr.message);
    // A group left with nobody in it goes.
    const left = [...new Set(rows.map((m) => m.group_id))];
    const { data: still } = await admin.from('group_players').select('group_id').in('group_id', left);
    const empty = left.filter((x) => !((still ?? []) as { group_id: string }[]).some((s) => s.group_id === x));
    if (empty.length) await admin.from('groups').delete().in('id', empty);
    const code = await assignCode(admin, gid);
    await audit(admin, player.id, 'round', r.id, { groups: left }, { action: 'makeup_group', group_id: gid, players: ids, play_date: d, tee_time: t, reason: why });
    if (notify) {
      const when = `${formatRoundDate(d)}${t ? ` at ${formatTeeTime(d, t)}` : ''}`;
      const appUrl = process.env.APP_URL?.replace(/\/+$/, '');
      const per = new Map(ids.map((p) => [p, [`Your make-up round ${r.round_number}: ${when}.`, ...(appUrl ? [`Scorecard: ${appUrl}/c/${code}`] : [])]]));
      await tell(admin, ev, `Round ${r.round_number} make-up group: ${when}`, why, per);
    }
    return { groupId: gid };
  });
}

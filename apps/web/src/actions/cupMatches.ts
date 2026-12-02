'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { parseCupMatches } from '@/lib/cupMatches';
import { nameKey, suggestPlayer } from '@/lib/nameMatch';

/**
 * Commissioner: the matches of a team cup (0047), pasted one a line (see lib/cupMatches). Every name must be a player
 * on that side's team; the points are checked against the cup's final score. Replaces the cup's matches. Logged.
 */
export async function setCupMatches(eventId: string, text: string): Promise<ActionResult<{ saved: number; warning: string | null }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const body = z.string().max(20_000, 'That is too long').parse(text);
    const admin = createAdminClient();
    const { data: ev } = await admin.from('events').select('id, format').eq('id', id).maybeSingle();
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.format !== 'ryder_cup') throw new ActionError(ACT.invalid, 'Cup matches are for team cups');
    const { data: teams } = await admin.from('teams').select('id, name, score, sort_order').eq('event_id', id).order('sort_order');
    const ts = (teams ?? []) as { id: string; name: string; score: number | null }[];
    if (ts.length !== 2) throw new ActionError(ACT.invalid, 'The cup needs its two teams first');
    const { data: tm } = await admin.from('team_members').select('team_id, player_id').eq('event_id', id);
    const ids = ((tm ?? []) as { player_id: string }[]).map((m) => m.player_id);
    const { data: ps } = ids.length ? await admin.from('players').select('id, name').in('id', ids) : { data: [] };
    const nameOf = new Map(((ps ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    const roster = (teamId: string) => ((tm ?? []) as { team_id: string; player_id: string }[]).filter((m) => m.team_id === teamId).map((m) => ({ id: m.player_id, name: nameOf.get(m.player_id) ?? '' }));
    const [a, b] = [roster(ts[0]!.id), roster(ts[1]!.id)];
    const find = (n: string, side: { id: string; name: string }[], other: { id: string; name: string }[], team: string, otherTeam: string) => {
      const hit = side.find((p) => nameKey(p.name) === nameKey(n)) ?? suggestPlayer(n, side);
      if (hit) return hit.id;
      if (other.find((p) => nameKey(p.name) === nameKey(n)) ?? suggestPlayer(n, other)) throw new ActionError(ACT.invalid, `${n} is on ${otherTeam}, not ${team}`);
      throw new ActionError(ACT.invalid, `${n} is not on ${team}`);
    };

    const { rows, bad } = parseCupMatches(body);
    if (bad.length) throw new ActionError(ACT.invalid, `Write each match like "9:20 | Best ball | A & B | C & D | 1-0": ${bad.slice(0, 2).join('; ')}`);
    const insert = rows.map((r, k) => ({
      event_id: id, sort_order: k, label: r.label, segment: r.segment, note: r.note,
      side_a: r.a.map((n) => find(n, a, b, ts[0]!.name, ts[1]!.name)),
      side_b: r.b.map((n) => find(n, b, a, ts[1]!.name, ts[0]!.name)),
      points_a: r.pointsA, points_b: r.pointsB,
    }));
    const { error: dErr } = await admin.from('cup_matches').delete().eq('event_id', id);
    if (dErr) throw new Error(dErr.message);
    if (insert.length) {
      const { error } = await admin.from('cup_matches').insert(insert);
      if (error) throw new Error(error.message);
    }
    const sum = (k: 'points_a' | 'points_b') => insert.reduce((s, r) => s + r[k], 0);
    const [sa, sb] = [sum('points_a'), sum('points_b')];
    const known = ts[0]!.score != null && ts[1]!.score != null;
    const warning = insert.length && known && (sa !== Number(ts[0]!.score) || sb !== Number(ts[1]!.score))
      ? `The matches add up to ${ts[0]!.name} ${sa} – ${ts[1]!.name} ${sb}, but the final score is ${Number(ts[0]!.score)} – ${Number(ts[1]!.score)}`
      : null;
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: null, after: { action: 'cup_matches', matches: insert.length } });
    return { saved: insert.length, warning };
  });
}

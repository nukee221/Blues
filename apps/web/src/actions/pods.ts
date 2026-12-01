'use server';
import { z } from 'zod';
import { podSeeds, podStandings, type PodRow } from '@hgt/scoring';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { cryptoRng } from '@/lib/bracketState';
import { dealPods, podName } from '@/lib/pods';
import { roundRobin } from '@hgt/scoring';
import { loadCard } from '@/lib/cardData';
import { noteMatchWon } from '@/lib/followNotes';
import { liveMatch } from '@/lib/scorecardView';

/**
 * World Cup pods (Batch 2 step 9a): the commissioner draws the registered players into pods, every
 * pair in a pod plays once, results are entered (win 1, halve ½), and the pod standings follow
 * podStandings (head to head splits two tied players; the commissioner orders the rest). Reads use
 * the signed-in user's client (RLS: drafts hidden); writes go through the service role after the
 * commissioner check and are audited.
 */

const uuid = z.string().uuid('Invalid id');
type Admin = ReturnType<typeof createAdminClient>;

async function podsEvent(admin: Admin, eventId: string) {
  const { data, error } = await admin.from('events').select('id, status, format, bracket_type, team_match').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Event not found');
  if (data.format !== 'match_play' || data.bracket_type !== 'pods' || data.team_match) throw new ActionError(ACT.invalid, 'This event does not use pods');
  if (data.status === 'final') throw new ActionError(ACT.eventFinal, 'This event is final; reopen it to change the pods');
  const { data: br, error: bErr } = await admin.from('brackets').select('id').eq('event_id', eventId).maybeSingle();
  if (bErr) throw new Error(bErr.message);
  if (br) throw new ActionError(ACT.wrongStatus, 'The knockout is drawn: the pods can no longer change');
  return data as { id: string; status: string };
}

async function audit(admin: Admin, actor: string, entityId: string, before: unknown, after: unknown) {
  const { error } = await admin.from('audit_log').insert({ actor_player_id: actor, entity: 'pods', entity_id: entityId, before, after });
  if (error) throw new Error(error.message);
}

/**
 * Commissioner: draw the registered players into `count` pods ('balanced' by handicap, or 'random')
 * and make every pod's round-robin matches. Replaces an earlier draw while no result is in.
 */
export async function drawPods(eventId: string, count: number, method: 'balanced' | 'random'): Promise<ActionResult<{ pods: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const n = z.number().int().min(1, 'At least 1 pod').max(26, 'At most 26 pods').parse(count);
    const how = z.enum(['balanced', 'random']).parse(method);
    const admin = createAdminClient();
    await podsEvent(admin, id);
    const { data: played, error: pErr } = await admin.from('pod_matches').select('id').eq('event_id', id).or('winner.not.is.null,halved.eq.true').limit(1);
    if (pErr) throw new Error(pErr.message);
    if ((played ?? []).length) throw new ActionError(ACT.scoresEntered, 'Pod results are already in: the pods can no longer be redrawn');
    const { data: regs, error: rErr } = await admin.from('registrations').select('player_id, players(handicap_index)').eq('event_id', id).eq('status', 'registered');
    if (rErr) throw new Error(rErr.message);
    const field = ((regs ?? []) as unknown as { player_id: string; players: { handicap_index: number | string | null } | null }[]).map((r) => ({
      id: r.player_id,
      index: r.players?.handicap_index == null ? null : Number(r.players.handicap_index),
    }));
    if (field.length < 2) throw new ActionError(ACT.invalid, 'At least two players must be registered');
    const dealt = dealPods(field, n, how, cryptoRng);

    const { data: before } = await admin.from('pods').select('name, pod_members(player_id)').eq('event_id', id).order('sort_order');
    const { error: dErr } = await admin.from('pods').delete().eq('event_id', id);
    if (dErr) throw new Error(dErr.message);
    for (const [i, members] of dealt.entries()) {
      const { data: pod, error } = await admin.from('pods').insert({ event_id: id, name: podName(i), sort_order: i }).select('id').single();
      if (error) throw new Error(error.message);
      const { error: mErr } = await admin.from('pod_members').insert(members.map((player_id) => ({ pod_id: pod.id, event_id: id, player_id })));
      if (mErr) throw new Error(mErr.message);
      const pairs = roundRobin(members);
      if (pairs.length) {
        const { error: xErr } = await admin.from('pod_matches').insert(pairs.map(([a, b]) => ({ pod_id: pod.id, event_id: id, player_a: a, player_b: b })));
        if (xErr) throw new Error(xErr.message);
      }
    }
    await audit(admin, player.id, id, { pods: before ?? [] }, { action: 'draw', method: how, pods: dealt });
    return { pods: dealt.length };
  });
}

/** Commissioner: a pod match's result: the winner's id, 'halved', or null to clear it; `score` as written ("2&1"). */
export async function setPodResult(eventId: string, matchId: string, outcome: string | null, score: string | null): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const mid = uuid.parse(matchId);
    const sc = z.string().trim().max(20, 'Score is too long').nullable().parse(score?.trim() ? score : null);
    const admin = createAdminClient();
    await podsEvent(admin, id);
    const { data: m, error } = await admin.from('pod_matches').select('id, player_a, player_b, winner, halved, score').eq('id', mid).eq('event_id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!m) throw new ActionError(ACT.notFound, 'Match not found');
    if (outcome !== null && outcome !== 'halved' && outcome !== m.player_a && outcome !== m.player_b) {
      throw new ActionError(ACT.invalid, 'The winner must be one of the match’s players');
    }
    const next = { winner: outcome === null || outcome === 'halved' ? null : outcome, halved: outcome === 'halved', score: outcome === null ? null : sc };
    const { error: uErr } = await admin.from('pod_matches').update(next).eq('id', mid);
    if (uErr) throw new Error(uErr.message);
    await audit(admin, player.id, id, { match: mid, winner: m.winner, halved: m.halved, score: m.score }, { match: mid, ...next });
    if (next.winner) await noteMatchWon(admin, id, next.winner, next.score ?? 'their match', `pod:${mid}`);
    return null;
  });
}

/**
 * Commissioner: the order of players tied in a pod that head to head does not split (e.g. after a
 * playoff or horse race): `order` lists them first to last. Other players' tie order is cleared.
 */
export async function setPodTieOrder(eventId: string, podId: string, order: string[]): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const pid = uuid.parse(podId);
    const ids = z.array(uuid).max(64).parse(order);
    if (new Set(ids).size !== ids.length) throw new ActionError(ACT.duplicatePlayer, 'A player is listed twice');
    const admin = createAdminClient();
    await podsEvent(admin, id);
    const { data: members, error } = await admin.from('pod_members').select('player_id, tie_order').eq('pod_id', pid).eq('event_id', id);
    if (error) throw new Error(error.message);
    const inPod = new Set((members ?? []).map((m) => m.player_id as string));
    if (!ids.every((x) => inPod.has(x))) throw new ActionError(ACT.invalid, 'Every player must be in this pod');
    const { error: cErr } = await admin.from('pod_members').update({ tie_order: null }).eq('pod_id', pid);
    if (cErr) throw new Error(cErr.message);
    for (const [k, playerId] of ids.entries()) {
      const { error: uErr } = await admin.from('pod_members').update({ tie_order: k + 1 }).eq('pod_id', pid).eq('player_id', playerId);
      if (uErr) throw new Error(uErr.message);
    }
    await audit(admin, player.id, id, { pod: pid, tie_order: members }, { pod: pid, tie_order: ids });
    return null;
  });
}

export type PodMatchView = {
  id: string;
  a: string;
  b: string;
  winner: string | null;
  halved: boolean;
  score: string | null;
  /** A scorecard exists for the match. */
  hasCard: boolean;
  /** Live status from the card ("Alex 2 UP thru 12") while it has scores and no result. */
  live: string | null;
  /** The card's code: only for the match's two players and commissioners. */
  code: string | null;
};
export type PodView = { id: string; name: string; members: string[]; standings: PodRow[]; matches: PodMatchView[] };
export type PodsView = {
  eventId: string;
  eventName: string;
  eventStatus: string;
  advance: number | null;
  registered: number;
  pods: PodView[];
  names: Record<string, string>;
  me: string;
  isCommissioner: boolean;
  /** Every pod match has a result. */
  podsDone: boolean;
  /** Suggested knockout seeds (pod winners by points, then runners-up, ...), and whether an undecided tie blocks them. */
  seeds: string[];
  seedsBlocked: boolean;
  knockoutDrawn: boolean;
};

/** Pods, their matches and standings, read with the signed-in user's client (drafts are not_found). */
export async function getPodsView(eventId: string): Promise<ActionResult<PodsView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const id = uuid.parse(eventId);
    const supabase = await createServerClient();
    const { data: ev, error } = await supabase.from('events').select('id, name, status, format, bracket_type, pod_advance').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.bracket_type !== 'pods') throw new ActionError(ACT.invalid, 'This event does not use pods');
    const [{ data: pods, error: pErr }, { data: members, error: mErr }, { data: matches, error: xErr }, { data: regs, error: rErr }] = await Promise.all([
      supabase.from('pods').select('id, name, sort_order').eq('event_id', id),
      supabase.from('pod_members').select('pod_id, player_id, tie_order').eq('event_id', id),
      supabase.from('pod_matches').select('id, pod_id, player_a, player_b, winner, halved, score, group_id').eq('event_id', id),
      supabase.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered'),
    ]);
    for (const e of [pErr, mErr, xErr, rErr]) if (e) throw new Error(e.message);
    const memberRows = (members ?? []) as { pod_id: string; player_id: string; tie_order: number | null }[];
    const ids = [...new Set(memberRows.map((m) => m.player_id))];
    const { data: people, error: nErr } = ids.length ? await supabase.from('public_players').select('id, name').in('id', ids) : { data: [], error: null };
    if (nErr) throw new Error(nErr.message);
    const names: Record<string, string> = {};
    for (const p of (people ?? []) as { id: string; name: string }[]) names[p.id] = p.name;
    const matchRows = (matches ?? []) as { id: string; pod_id: string; player_a: string; player_b: string; winner: string | null; halved: boolean; score: string | null; group_id: string | null }[];
    // Live labels from the cards of matches still being played; codes for the viewer's own matches.
    const isCommissioner = player.is_commissioner === true;
    const liveOf = new Map<string, string>();
    const open = matchRows.filter((m) => m.group_id && !m.winner && !m.halved);
    if (open.length) {
      const { data: groups, error: gErr } = await supabase.from('groups').select('id, round_id, start_hole').in('id', open.map((m) => m.group_id!));
      if (gErr) throw new Error(gErr.message);
      await Promise.all(
        ((groups ?? []) as { id: string; round_id: string; start_hole: number }[]).map(async (g) => {
          const card = await loadCard(supabase, g);
          if (!Object.values(card.scores).some((row) => row.some((x) => x != null))) return;
          const m = liveMatch({ players: card.players.map((p) => ({ ...p, name: names[p.id] ?? p.name })), holes: card.holes, startHole: g.start_hole, matchStrokes: card.event.matchStrokes, allowHalve: true }, card.scores);
          if (m) liveOf.set(g.id, m.label);
        }),
      );
    }
    const codeGroups = matchRows.filter((m) => m.group_id && (isCommissioner || m.player_a === player.id || m.player_b === player.id)).map((m) => m.group_id!);
    const codeOf = new Map<string, string>();
    if (codeGroups.length) {
      const { data: codes, error: cErr } = await createAdminClient().from('groups').select('id, code').in('id', codeGroups);
      if (cErr) throw new Error(cErr.message);
      for (const c of (codes ?? []) as { id: string; code: string | null }[]) if (c.code) codeOf.set(c.id, c.code);
    }
    const view: PodView[] = ((pods ?? []) as { id: string; name: string; sort_order: number }[])
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((p) => {
        const ms = memberRows.filter((m) => m.pod_id === p.id);
        const pm = matchRows.filter((m) => m.pod_id === p.id).map((m) => ({
          id: m.id, a: m.player_a, b: m.player_b, winner: m.winner, halved: m.halved, score: m.score,
          hasCard: !!m.group_id, live: m.group_id ? liveOf.get(m.group_id) ?? null : null, code: m.group_id ? codeOf.get(m.group_id) ?? null : null,
        }));
        const order: Record<string, number> = {};
        for (const m of ms) if (m.tie_order != null) order[m.player_id] = m.tie_order;
        const standings = podStandings(
          ms.map((m) => m.player_id),
          pm.map((m) => ({ a: m.a, b: m.b, result: m.halved ? 'halved' : m.winner })),
          order,
        );
        return { id: p.id, name: p.name, members: ms.map((m) => m.player_id), standings, matches: pm };
      });
    const { data: br, error: bErr } = await supabase.from('brackets').select('id').eq('event_id', id).maybeSingle();
    if (bErr) throw new Error(bErr.message);
    const advance = (ev.pod_advance as number | null) ?? 0;
    const { seeds, blocked } = podSeeds(view.map((p) => p.standings), advance);
    return {
      podsDone: view.length > 0 && view.every((p) => p.matches.every((m) => m.winner || m.halved)),
      seeds,
      seedsBlocked: blocked,
      knockoutDrawn: !!br,
      eventId: id,
      eventName: ev.name as string,
      eventStatus: ev.status as string,
      advance: (ev.pod_advance as number | null) ?? null,
      registered: (regs ?? []).length,
      pods: view,
      names,
      me: player.id,
      isCommissioner,
    };
  });
}

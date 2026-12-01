import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * A private chat note (0032) to everyone following any of `subjects` (a player, or a team's players):
 * "★ {name} …". `key` makes it once-only per follower. Best effort: never fails the caller.
 */
export async function noteFollowers(admin: SupabaseClient, subjects: string[], text: (name: string) => string, eventId: string | null, key: string): Promise<void> {
  try {
    if (subjects.length === 0) return;
    const [{ data: f }, { data: people }] = await Promise.all([
      admin.from('follows').select('follower_id, followee_id').in('followee_id', subjects),
      admin.from('players').select('id, name').in('id', subjects),
    ]);
    const nameOf = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    const followers = new Map<string, string[]>();
    for (const r of (f ?? []) as { follower_id: string; followee_id: string }[]) {
      if (subjects.includes(r.follower_id)) continue; // a teammate following a teammate: they know already
      followers.set(r.follower_id, [...(followers.get(r.follower_id) ?? []), r.followee_id]);
    }
    const rows = [...followers.entries()].map(([follower, followed]) => ({
      kind: 'follow',
      author_id: null,
      for_player_id: follower,
      event_id: eventId,
      body: `★ ${text(followed.map((id) => nameOf.get(id) ?? 'A player you follow').join(' & '))}`.slice(0, 1000),
      dedupe_key: `${key}:${follower}`,
    }));
    if (rows.length) await admin.from('chat_messages').upsert(rows, { onConflict: 'dedupe_key', ignoreDuplicates: true });
  } catch {
    // ignored on purpose
  }
}

/** "eagle", "albatross", "hole-in-one" for gross scores 2+ under par (null otherwise). */
export function bigHole(gross: number, par: number): string | null {
  if (gross === 1) return 'a hole-in-one';
  if (gross <= par - 3) return 'an albatross';
  if (gross <= par - 2) return 'an eagle';
  return null;
}

/** "+2", "−1", "E" (gross to par). */
export const toParText = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/**
 * After a stroke card is signed: "★ X finished round 1 of the Masters: 38 (+2)" for each player with every
 * hole scored (gross; once per card, so signing again after a reopen does not repeat it).
 */
export async function noteRoundFinished(admin: SupabaseClient, groupId: string): Promise<void> {
  try {
    const { loadCard } = await import('@/lib/cardData');
    const { data: group } = await admin.from('groups').select('id, round_id').eq('id', groupId).maybeSingle();
    if (!group) return;
    const card = await loadCard(admin, group as { id: string; round_id: string });
    if (card.round.kind !== 'stroke') return;
    const { data: round } = await admin.from('rounds').select('round_number, event_id, events(name)').eq('id', card.round.id).maybeSingle();
    const eventName = (round?.events as unknown as { name: string } | null)?.name ?? 'the event';
    for (const p of card.players) {
      if (p.withdrawn) continue;
      const g = card.holes.map((_, i) => card.scores[p.id]?.[i] ?? null);
      if (g.some((x) => x == null)) continue;
      const gross = (g as number[]).reduce((a, b) => a + b, 0);
      const par = card.holes.reduce((a, h) => a + h.par, 0);
      await noteFollowers(admin, [p.id], (n) => `${n} finished round ${round?.round_number ?? 1} of ${eventName}: ${gross} (${toParText(gross - par)}).`, (round?.event_id as string) ?? null, `round:${groupId}:${p.id}`);
    }
  } catch {
    // ignored on purpose
  }
}

/** "★ X won their match 3&2 (Masters)": a bracket or pod match winner (a team id means its players). */
export async function noteMatchWon(admin: SupabaseClient, eventId: string, winnerId: string, result: string, key: string): Promise<void> {
  try {
    const [{ data: ev }, { data: tm }] = await Promise.all([
      admin.from('events').select('name').eq('id', eventId).maybeSingle(),
      admin.from('team_members').select('player_id').eq('team_id', winnerId),
    ]);
    const players = ((tm ?? []) as { player_id: string }[]).map((m) => m.player_id);
    const subjects = players.length ? players : [winnerId];
    const how = result === 'Forfeit' ? 'by forfeit' : result;
    await noteFollowers(admin, subjects, (n) => `${n} won ${players.length ? 'with their team' : 'their match'} ${how} (${(ev?.name as string) ?? 'match play'}).`, eventId, key);
  } catch {
    // ignored on purpose
  }
}

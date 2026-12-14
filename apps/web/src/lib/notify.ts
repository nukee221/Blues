import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import type { Pusher } from '@/lib/push';

/** The four kinds a player switches on or off on Me › Notifications (store apps, 2026-12-14). */
export type NotifyKind = 'tee' | 'results' | 'chat' | 'follows';
export type NotifyItem = { playerId: string; title: string; body: string; url: string };

/**
 * Sends each item to every phone of its player, unless the player turned that kind off. Phones the notification
 * service no longer knows are removed. Returns the players reached on at least one phone. Never throws: a failed
 * notification must not undo or block the action that caused it.
 */
export async function notifyPlayers(admin: SupabaseClient, pusher: Pusher | null, kind: NotifyKind, items: NotifyItem[]): Promise<Set<string>> {
  const reached = new Set<string>();
  if (!pusher || items.length === 0) return reached;
  try {
    const ids = [...new Set(items.map((i) => i.playerId))];
    const col = `notify_${kind}`;
    const { data: players, error: pErr } = await admin.from('players').select(`id, ${col}`).in('id', ids);
    if (pErr) throw new Error(pErr.message);
    const wanted = new Set(((players ?? []) as unknown as Record<string, unknown>[]).filter((p) => p[col] !== false).map((p) => p.id as string));
    if (wanted.size === 0) return reached;
    const { data: devices, error: dErr } = await admin.from('push_devices').select('player_id, token').in('player_id', [...wanted]);
    if (dErr) throw new Error(dErr.message);
    const owner = new Map<string, string>();
    const msgs = items.filter((i) => wanted.has(i.playerId)).flatMap((i) =>
      ((devices ?? []) as { player_id: string; token: string }[]).filter((d) => d.player_id === i.playerId).map((d) => {
        owner.set(d.token, i.playerId);
        return { token: d.token, title: i.title, body: i.body, url: i.url };
      }));
    if (msgs.length === 0) return reached;
    const results = await pusher.send(msgs);
    for (const r of results) if (r.ok) reached.add(owner.get(r.token)!);
    const dead = results.filter((r) => r.dead).map((r) => r.token);
    if (dead.length) await admin.from('push_devices').delete().in('token', dead);
  } catch (e) {
    // No tokens or keys in the log.
    console.error(`[notify] ${kind} notifications not sent: ${e instanceof Error ? e.message : 'unknown error'}`);
  }
  return reached;
}

/** Who should still get the email: everyone not reached by a notification, plus those who kept "Also email me" on. */
export async function emailStillWanted(admin: SupabaseClient, kind: 'tee' | 'results', playerIds: string[], pushed: Set<string>): Promise<Set<string>> {
  const keep = new Set(playerIds.filter((id) => !pushed.has(id)));
  const reached = playerIds.filter((id) => pushed.has(id));
  if (reached.length === 0) return keep;
  const col = `email_${kind}`;
  const { data, error } = await admin.from('players').select(`id, ${col}`).in('id', reached);
  // If the switches can't be read, send the email: a doubled message beats a missed tee time.
  if (error) return new Set(playerIds);
  for (const p of (data ?? []) as unknown as Record<string, unknown>[]) if (p[col] !== false) keep.add(p.id as string);
  return keep;
}

/** Who follows each of these players (player follows, 0031; not spectators). */
export async function followersOf(admin: SupabaseClient, playerIds: string[]): Promise<{ follower_id: string; followee_id: string }[]> {
  if (playerIds.length === 0) return [];
  const { data, error } = await admin.from('follows').select('follower_id, followee_id').in('followee_id', playerIds);
  if (error) return [];
  return (data ?? []) as { follower_id: string; followee_id: string }[];
}

/** Place by points, ties sharing the better place (3 players on 162.5 are all 3rd). */
export function placesByPoints(rows: { playerId: string; points: number }[]): Map<string, number> {
  return new Map(rows.map((r) => [r.playerId, 1 + rows.filter((o) => o.points > r.points).length]));
}

/** Run notifications once the action has replied; outside a request (unit tests) run them now, without waiting. */
export function afterReply(fn: () => Promise<unknown>): void {
  const safe = () => fn().catch((e) => console.error(`[notify] ${e instanceof Error ? e.message : 'failed'}`));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

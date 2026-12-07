'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { assertOnTour } from '@/lib/tourAccess';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { EMOJIS, type ChatEmoji } from '@/lib/chat';

/** League chat (0030): read with the user's client; writes through the service role after these checks. */

const PAGE = 50;
const PER_MINUTE = 6;

export type ChatMessage = {
  id: string;
  createdAt: string;
  authorId: string | null;
  authorName: string | null;
  photoVersion: number;
  auto: boolean;
  /** A private note about a player you follow (only you see it). */
  follow: boolean;
  body: string;
  eventId: string | null;
  reactions: { emoji: ChatEmoji; count: number; mine: boolean }[];
  canDelete: boolean;
};
export type ChatView = { messages: ChatMessage[]; me: string; hasMore: boolean };

/** The latest messages (oldest first), or the ones before `before` (an ISO time) for "show earlier". */
export async function getChat(before?: string): Promise<ActionResult<ChatView>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const supabase = await createServerClient();
    let q = supabase.from('chat_messages').select('id, created_at, author_id, kind, body, event_id').order('created_at', { ascending: false }).limit(PAGE + 1);
    if (before) q = q.lt('created_at', z.iso.datetime({ offset: true }).parse(before));
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as { id: string; created_at: string; author_id: string | null; kind: string; body: string; event_id: string | null }[];
    const page = rows.slice(0, PAGE);
    const ids = page.map((r) => r.id);
    const authors = [...new Set(page.map((r) => r.author_id).filter((a): a is string => !!a))];
    const [{ data: people }, { data: reactions }] = await Promise.all([
      authors.length ? supabase.from('public_players').select('id, name, photo_version').in('id', authors) : Promise.resolve({ data: [] }),
      ids.length ? supabase.from('chat_reactions').select('message_id, player_id, emoji').in('message_id', ids) : Promise.resolve({ data: [] }),
    ]);
    const personOf = new Map(((people ?? []) as { id: string; name: string; photo_version: number | null }[]).map((p) => [p.id, p]));
    const reactRows = (reactions ?? []) as { message_id: string; player_id: string; emoji: ChatEmoji }[];
    const messages: ChatMessage[] = page.reverse().map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      authorId: r.author_id,
      authorName: r.author_id ? personOf.get(r.author_id)?.name ?? 'Player' : null,
      photoVersion: Number(personOf.get(r.author_id ?? '')?.photo_version ?? 0),
      auto: r.kind === 'auto' || r.kind === 'follow',
      follow: r.kind === 'follow',
      body: r.body,
      eventId: r.event_id,
      reactions: EMOJIS.map((emoji) => {
        const these = reactRows.filter((x) => x.message_id === r.id && x.emoji === emoji);
        return { emoji, count: these.length, mine: these.some((x) => x.player_id === player.id) };
      }).filter((x) => x.count > 0),
      canDelete: r.kind === 'user' && (r.author_id === player.id || player.is_commissioner === true),
    }));
    return { messages, me: player.id, hasMore: rows.length > PAGE };
  });
}

/** Post a message (1–1000 characters; at most 6 a minute). */
export async function postMessage(body: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const text = z.string().trim().min(1, 'Write something first').max(1000, 'That message is too long (1000 characters at most)').parse(body);
    const admin = createAdminClient();
    const since = new Date(Date.now() - 60_000).toISOString();
    const { count, error: cErr } = await admin.from('chat_messages').select('id', { count: 'exact', head: true }).eq('author_id', player.id).gte('created_at', since);
    if (cErr) throw new Error(cErr.message);
    if ((count ?? 0) >= PER_MINUTE) throw new ActionError(ACT.invalid, 'Slow down a little: try again in a minute');
    const { error } = await admin.from('chat_messages').insert({ author_id: player.id, kind: 'user', body: text });
    if (error) throw new Error(error.message);
    await markChatRead();
    return null;
  });
}

/** Delete a message: your own, or any as a commissioner (automatic posts too, for commissioners). Logged. */
export async function deleteMessage(messageId: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(messageId);
    const admin = createAdminClient();
    const { data: m, error } = await admin.from('chat_messages').select('id, author_id, kind, body, deleted_at').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!m || m.deleted_at) throw new ActionError(ACT.notFound, 'Message not found');
    const mine = m.author_id === player.id && m.kind === 'user';
    if (!mine && !player.is_commissioner) throw new ActionError(ACT.invalid, 'You can delete only your own messages');
    const { error: uErr } = await admin.from('chat_messages').update({ deleted_at: new Date().toISOString(), deleted_by: player.id }).eq('id', id);
    if (uErr) throw new Error(uErr.message);
    if (!mine) await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'chat_message', entity_id: id, before: { body: m.body, author_id: m.author_id }, after: { deleted: true } });
    return null;
  });
}

/** Add or take back your reaction. */
export async function toggleReaction(messageId: string, emoji: string): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const id = z.string().uuid().parse(messageId);
    const e = z.enum(EMOJIS).parse(emoji);
    const admin = createAdminClient();
    // Only on a message the player can see: not deleted, and not someone else's private note.
    const { data: m, error: mErr } = await admin.from('chat_messages').select('id, deleted_at, for_player_id').eq('id', id).maybeSingle();
    if (mErr) throw new Error(mErr.message);
    if (!m || m.deleted_at || (m.for_player_id && m.for_player_id !== player.id)) throw new ActionError(ACT.notFound, 'Message not found');
    const { data: had } = await admin.from('chat_reactions').select('message_id').eq('message_id', id).eq('player_id', player.id).eq('emoji', e).maybeSingle();
    const { error } = had
      ? await admin.from('chat_reactions').delete().eq('message_id', id).eq('player_id', player.id).eq('emoji', e)
      : await admin.from('chat_reactions').insert({ message_id: id, player_id: player.id, emoji: e });
    if (error && error.code !== '23505') throw new Error(error.message);
    return null;
  });
}

/** The signed-in player has seen the chat up to now. */
export async function markChatRead(): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const { error } = await createAdminClient().from('chat_reads').upsert({ player_id: player.id, last_read_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Whether anything was posted (by someone else) since the player last opened the chat: the tab's dot. */
export async function chatHasNew(): Promise<ActionResult<boolean>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    const admin = createAdminClient();
    const { data: read } = await admin.from('chat_reads').select('last_read_at').eq('player_id', player.id).maybeSingle();
    // Everyone's messages and my own private notes (0032), not my own posts.
    let q = admin.from('chat_messages').select('id', { count: 'exact', head: true }).is('deleted_at', null).or(`author_id.is.null,author_id.neq.${player.id}`).or(`for_player_id.is.null,for_player_id.eq.${player.id}`);
    if (read?.last_read_at) q = q.gt('created_at', read.last_read_at as string);
    const { count, error } = await q;
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  });
}

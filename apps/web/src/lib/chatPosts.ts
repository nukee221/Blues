import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The app's own posts in the league chat (author null, kind 'auto'). Best effort: a chat failure never
 * fails the action that caused it (registering, sending a tee sheet, finalizing).
 */
export async function postAuto(admin: SupabaseClient, body: string, eventId: string | null = null): Promise<void> {
  try {
    await admin.from('chat_messages').insert({ kind: 'auto', author_id: null, body: body.slice(0, 1000), event_id: eventId });
  } catch {
    // ignored on purpose
  }
}

/** "1. Smith 112.5 · 2. Edwards 90 · 3. Wood 75": the top of a finished event, by points earned. */
export function podium(awards: { name: string; points: number }[], top = 3): string {
  return [...awards]
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .slice(0, top)
    .map((a, i) => `${i + 1}. ${a.name} ${Number.isInteger(a.points) ? a.points : a.points.toFixed(1)}`)
    .join(' · ');
}

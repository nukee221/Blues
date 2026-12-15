import { createHash } from 'node:crypto';

/**
 * Server-controlled score revisions (reviewer, 2026-12-15; migration 0097). Every stored score has a revision the
 * database raises on each change and the writer that made it. A phone sends the revision it last saw (`base`), so a
 * wrong phone clock or a late offline upload can never undo a newer score or a commissioner's correction.
 * Stephen (2026-12-15): the scorer may change a corrected hole again, but only once the phone has received it.
 */
export type StoredScore = { gross: number; revision: number; writer: string; client_ts: string | null };
export type IncomingScore = { gross: number; t: number; base?: number | null };
/** insert / update: write it. same: nothing to write (a repeat, or older than this phone's own saved value).
 *  superseded: the stored score is newer than what the phone saw; the phone is sent the stored one. */
export type Decision = 'insert' | 'update' | 'same' | 'superseded';

export const isCommissionerWriter = (w: string | null | undefined) => !!w && w.startsWith('commissioner:');

export function decideScore(row: StoredScore | null, e: IncomingScore, writer: string): Decision {
  if (!row) return 'insert';
  const storedT = row.client_ts ? Date.parse(row.client_ts) : null;
  const notNewer = storedT != null && storedT >= e.t;
  if (e.base != null) {
    if (e.base === row.revision) return 'update';
    // This phone wrote the stored score itself: its own clock orders its own edits.
    if (row.writer === writer) return notNewer ? 'same' : 'update';
    return 'superseded';
  }
  // A page cached before revisions (no base): newest wins as before, but never over the commissioner.
  if (isCommissionerWriter(row.writer)) return 'superseded';
  return notNewer ? 'same' : 'update';
}

/** A writer id for a scorer phone: a short hash of its device token (the token itself is never stored). */
export function deviceWriter(token: string): string {
  return `device:${createHash('sha256').update(token).digest('hex').slice(0, 16)}`;
}

/**
 * Everyday rounds (reviewer 2026-12-16, finding 2): the writer is the player on one phone, so two phones signed in
 * to the same account are two writers and the revision rule applies between them. The phone id is a random id the
 * page keeps (lib/deviceId.ts); only a short hash of it is stored. Old pages send none: `player:<id>` as before.
 */
export function playerWriter(playerId: string, device: unknown): string {
  if (typeof device !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(device)) return `player:${playerId}`;
  return `player:${playerId}:${createHash('sha256').update(device).digest('hex').slice(0, 12)}`;
}

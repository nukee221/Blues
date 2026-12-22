import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { STAT_COLUMN, statsToRow, type HoleStats, type StatKey } from '@/lib/golfStats';

/**
 * Writing everyday-round scores (HQ #38). The database decides which edit stands, in the write itself: each row is
 * changed only while its saved time (client_ts) is older than the edit's. A phone that waited for signal, a repeated
 * request, or two phones at the same moment can't put an older score or older stats over newer ones. There is no
 * "read, then write anyway" step. Uses the released columns only (no database update needed).
 */

/** One change to one row. `gross` null: a stats-only change (the score shown on the phone is only used if the row is missing). */
export type ScoreWrite = { row: string; hole: number; at: number; gross: number | null; shownGross: number; stats?: HoleStats; fields?: StatKey[] };
export type Current = { gross: number; at: string | null };
export type WriteResult = { saved: true } | { saved: false; part: 'score' | 'stats' | 'all'; current: Current };

type Level = 88 | 77 | 63;
const PARALLEL = 10;

export function casualScoreWriter(admin: SupabaseClient) {
  let level: Level = 88;
  const statCols = (w: ScoreWrite): Record<string, unknown> => {
    if (!w.stats) return {};
    const all = statsToRow(w.stats, level) as Record<string, unknown>;
    if (!w.fields) return all;
    const keep = new Set<string>(w.fields.map((f) => STAT_COLUMN[f]));
    return Object.fromEntries(Object.entries(all).filter(([k]) => keep.has(k)));
  };
  /** Before 0088 / 0077 are on the database: save what it can hold. */
  async function run<T>(q: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
    for (;;) {
      const { data, error } = await q();
      if (!error) return data;
      if (level === 88 && /tee_club/.test(error.message)) level = 77;
      else if (level >= 77 && /green|penalty_types|fairway_bunker|first_putt|made_putt/.test(error.message)) level = 63;
      else throw new Error(error.message);
    }
  }
  const iso = (w: ScoreWrite) => new Date(w.at).toISOString();
  const insertRow = (w: ScoreWrite) => ({ round_player_id: w.row, hole: w.hole, gross: w.gross ?? w.shownGross, client_ts: iso(w), ...statCols(w) });
  const key = (row: string, hole: number) => `${row}:${hole}`;

  /** Holes not scored yet. A row that is there already (even one added this instant) is left alone; returns the added ones. */
  async function insertNew(ws: ScoreWrite[]): Promise<Set<string>> {
    const added = new Set<string>();
    // Rows with the same columns go together (a mixed list would blank the missing ones).
    const groups = new Map<string, ScoreWrite[]>();
    for (const w of ws) {
      const k = w.stats ? (w.fields ? [...w.fields].sort().join() : 'all') : '';
      groups.set(k, [...(groups.get(k) ?? []), w]);
    }
    await Promise.all([...groups.values()].map(async (g) => {
      const data = await run(() => admin.from('casual_scores').upsert(g.map(insertRow), { onConflict: 'round_player_id,hole', ignoreDuplicates: true }).select('round_player_id, hole'));
      for (const r of (data ?? []) as { round_player_id: string; hole: number }[]) added.add(key(r.round_player_id, r.hole));
    }));
    return added;
  }

  async function change(w: ScoreWrite): Promise<WriteResult> {
    for (let turn = 0; turn < 5; turn++) {
      const hit = await run(() => admin.from('casual_scores')
        .update({ ...(w.gross === null ? {} : { gross: w.gross }), client_ts: iso(w), ...statCols(w) })
        .eq('round_player_id', w.row).eq('hole', w.hole)
        .or(`client_ts.is.null,client_ts.lt."${iso(w)}"`)
        .select('hole'));
      if ((hit as unknown[] | null)?.length) return { saved: true };
      // Not changed: the row is as new or newer. Read it only to say what is there.
      const stored = (await run(() => admin.from('casual_scores').select('*').eq('round_player_id', w.row).eq('hole', w.hole).maybeSingle())) as Record<string, unknown> | null;
      if (!stored) {
        if ((await insertNew([w])).size) return { saved: true };
        continue;
      }
      const ts = stored.client_ts as string | null;
      if (ts === null || Date.parse(ts) < w.at) continue; // changed between the two calls: try again
      // What we wanted is what is there (this save again, or the same score from another phone): nothing to refuse.
      const scoreSame = w.gross === null || stored.gross === w.gross;
      const statsSame = Object.entries(statCols(w)).every(([k, v]) => JSON.stringify(stored[k] ?? null) === JSON.stringify(v ?? null));
      if (scoreSame && statsSame) return { saved: true };
      return { saved: false, part: scoreSame ? 'stats' : statsSame ? 'score' : 'all', current: { gross: Number(stored.gross), at: ts } };
    }
    throw new Error('Scores changed while saving; try again');
  }

  /** One result per write, in order. `ws` has at most one write per row and hole. */
  return async function write(ws: ScoreWrite[]): Promise<WriteResult[]> {
    if (!ws.length) return [];
    const added = await insertNew(ws);
    const out: WriteResult[] = new Array<WriteResult>(ws.length);
    for (let i = 0; i < ws.length; i += PARALLEL) {
      await Promise.all(ws.slice(i, i + PARALLEL).map(async (w, k) => {
        out[i + k] = added.has(key(w.row, w.hole)) ? { saved: true } : await change(w);
      }));
    }
    return out;
  };
}

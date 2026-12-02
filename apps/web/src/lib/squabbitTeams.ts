import { DEFAULT_STABLEFORD, type StablefordTable } from '@hgt/scoring';
import { toParValue, type SqEvent, type SqTable } from '@/lib/squabbitCsv';

/** Squabbit team formats the importer loads (the event's result table name). */
export const TEAM_TABLES = ['Best Ball', 'Shamble', 'Scramble', 'Alternate Shot', 'Team Quota', 'LIV'] as const;

export type SqTeam = { name: string; total: string; members: string[] };

/** A team result table: a team row (name, round values, total) followed by its player rows (",Name,…"). */
export function teamsFromTable(t: SqTable): SqTeam[] {
  const out: SqTeam[] = [];
  for (const r of t.rows) {
    const first = (r[0] ?? '').trim();
    if (first) out.push({ name: first, total: (r[r.length - 1] ?? '').trim(), members: [] });
    else if (out.length && (r[1] ?? '').trim()) out[out.length - 1]!.members.push(r[1]!.trim());
  }
  return out;
}

/**
 * Places from Squabbit's own table (already sorted best first): equal totals share a place; a team with
 * no total did not play (no place).
 */
export function tablePlacings(teams: SqTeam[]): { name: string; position: number; tied: boolean }[] {
  const played = teams.filter((t) => t.total !== '');
  return played.map((t, i) => {
    const first = played.findIndex((o) => o.total === t.total);
    return { name: t.name, position: first + 1, tied: played.filter((o) => o.total === t.total).length > 1 };
  });
}

const strokesOn = (playing: number, si: number | null) => (si == null ? 0 : Math.floor(playing / 18) + (si <= playing % 18 ? 1 : 0));
const KEYS: (keyof StablefordTable)[] = ['albatross', 'eagle', 'birdie', 'par', 'bogey', 'double', 'worse'];
const keyOf = (diff: number): keyof StablefordTable => KEYS[Math.max(0, Math.min(6, diff + 3))]!;

export type CardRule = { kind: 'strokes'; mode: 'net' | 'gross' } | { kind: 'points'; mode: 'net' | 'gross'; table: StablefordTable } | { kind: 'unknown' };

/**
 * How the cards' format rows were scored: strokes to par (net with the row's playing handicap, or gross), or
 * Stableford-style points (net or gross) with a table read from the cards themselves (unseen results keep the
 * default). Unknown when nothing fits every hole.
 */
export function cardRule(ev: SqEvent): CardRule {
  const holes: { diffNet: number; diffGross: number; value: string }[] = [];
  for (const r of ev.rounds) for (const g of r.groups) for (const c of g.cards) {
    for (let h = 0; h < 18; h++) {
      const gross = c.gross[h];
      const par = g.par[h];
      const v = c.values[h] ?? '';
      if (gross == null || par == null || v === '') continue;
      const st = strokesOn(Math.round(c.playing ?? 0), g.si[h] ?? null);
      holes.push({ diffNet: gross - st - par, diffGross: gross - par, value: v });
    }
  }
  if (holes.length === 0) return { kind: 'unknown' };
  const signed = holes.some((x) => x.value === 'E' || /^[+-]/.test(x.value));
  // A stray card (Squabbit kept an older handicap on one player) should not hide the rule: 95% of holes is enough.
  // Net and gross fit equally when nobody got strokes: then it is gross.
  if (signed) {
    const net = holes.filter((x) => toParValue(x.value) === x.diffNet).length;
    const gross = holes.filter((x) => toParValue(x.value) === x.diffGross).length;
    if (Math.max(net, gross) >= holes.length * 0.95) return { kind: 'strokes', mode: net > gross ? 'net' : 'gross' };
  }
  for (const mode of ['net', 'gross'] as const) {
    const seen = new Map<keyof StablefordTable, number>();
    let ok = true;
    for (const x of holes) {
      const k = keyOf(mode === 'net' ? x.diffNet : x.diffGross);
      const v = Number(x.value);
      if (!Number.isFinite(v)) { ok = false; break; }
      if (seen.has(k) && seen.get(k) !== v) { ok = false; break; }
      seen.set(k, v);
    }
    if (ok) {
      const table = { ...DEFAULT_STABLEFORD, ...Object.fromEntries(seen) } as StablefordTable;
      // Worse than double not seen: score it like a double (a negative-double table would otherwise jump back up to 0).
      if (!seen.has('worse') && seen.has('double')) table.worse = table.double;
      return { kind: 'points', mode: holes.every((x) => x.diffNet === x.diffGross) ? 'gross' : mode, table };
    }
  }
  return { kind: 'unknown' };
}

/** An individual result table (Strokeplay / Stableford): rows in Squabbit's order, equal totals share; no total = no place. */
export function individualPlacings(t: SqTable): { name: string; position: number }[] {
  const rows = t.rows.map((r) => ({ name: (r[0] ?? '').trim(), total: (r[r.length - 1] ?? '').trim() })).filter((r) => r.name && r.total);
  return rows.map((r) => ({ name: r.name, position: rows.findIndex((o) => o.total === r.total) + 1 }));
}

/** Guests take no season points: drop them and close the gaps (a player behind a guest moves up). */
export function withoutGuests<T extends { position: number }>(placings: T[], isGuest: (p: T) => boolean): T[] {
  const kept = placings.filter((p) => !isGuest(p));
  return kept.map((p) => ({ ...p, position: 1 + kept.filter((o) => o.position < p.position).length }));
}

/**
 * Things in an individual results table that the cards alone do not explain: a total with a round missing
 * (rain-out, storm), or a total that is not the rounds added up (penalty, head start).
 */
export function tableOddities(t: SqTable): string[] {
  const out: string[] = [];
  for (const r of t.rows) {
    const name = (r[0] ?? '').trim();
    const rounds = r.slice(1, -1).map((x) => x.trim());
    const total = (r[r.length - 1] ?? '').trim();
    if (!name || !total) continue;
    if (rounds.some((x) => x === '')) { out.push(`${name}: a round missing (${total})`); continue; }
    const sum = rounds.reduce((a, x) => a + (toParValue(x) ?? 0), 0);
    if (rounds.length > 1 && toParValue(total) !== sum) out.push(`${name}: rounds add up to ${sum > 0 ? '+' : ''}${sum === 0 ? 'E' : sum}, total ${total}`);
  }
  return out;
}

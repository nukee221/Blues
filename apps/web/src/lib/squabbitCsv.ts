/**
 * Reads a Squabbit "tournament CSV" export (the organizer's export): the title and date, the player list,
 * the result tables (one per format, e.g. "Strokeplay", "Shamble") and every scorecard, round by round,
 * group by group (course, tee time, par and stroke index per hole, each player's tee, gross scores and the
 * format row Squabbit computed with its playing handicap). Pure: no database, no network.
 */

export type SqCard = {
  name: string;
  tee: string;
  /** Handicap shown on the gross row (the index Squabbit used). */
  index: number | null;
  /** Format row: its name ("Stroke", "Shamble"…), the playing handicap on it, and the value per hole as shown. */
  format: string | null;
  playing: number | null;
  /** Gross per hole 1–18; null where not played (or picked up). */
  gross: (number | null)[];
  values: string[];
};
export type SqGroup = { course: string; date: string | null; teeTime: string | null; par: (number | null)[]; si: (number | null)[]; cards: SqCard[] };
export type SqRound = { number: number; groups: SqGroup[] };
export type SqTable = { name: string; header: string[]; rows: string[][] };
export type SqEvent = {
  title: string;
  date: string | null;
  players: { name: string; index: number | null }[];
  tables: SqTable[];
  rounds: SqRound[];
};

/** Minimal CSV: commas, double-quoted fields with "" escapes, \n or \r\n. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const MONTHS: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

/** "Apr 25  2026 9:12 AM" -> { date: '2026-04-25', time: '09:12' }. */
export function parseSqDate(s: string): { date: string | null; time: string | null } {
  const m = s.trim().match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/);
  if (!m || !MONTHS[m[1]!]) return { date: null, time: null };
  const date = `${m[3]}-${MONTHS[m[1]!]}-${m[2]!.padStart(2, '0')}`;
  if (!m[4]) return { date, time: null };
  let h = Number(m[4]) % 12;
  if (m[6] === 'PM') h += 12;
  return { date, time: `${String(h).padStart(2, '0')}:${m[5]}` };
}

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const t = s.trim();
  if (t === '' || t === 'Not set') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
/** The 18 hole columns of a scorecard row (skipping Out, In and Total). */
const holeCells = (r: string[]): string[] => [...r.slice(3, 12), ...r.slice(13, 22)];
const STAT_ROWS = new Set(['Putts', 'Chips', 'FIRs', 'GIRs', 'Fairway missed', 'Putt missed', 'Penalties', 'Bunker shots']);

export function parseSquabbit(text: string): SqEvent {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  const blank = (r: string[] | undefined) => !r || r.every((c) => c.trim() === '');
  const head = rows.find((r) => !blank(r));
  if (!head || head.length < 2) throw new Error('This does not look like a Squabbit tournament export');
  const ev: SqEvent = { title: head[0]!.trim(), date: parseSqDate(head[1] ?? '').date, players: [], tables: [], rounds: [] };

  let i = rows.indexOf(head) + 1;
  let round: SqRound | null = null;
  let group: SqGroup | null = null;
  let card: SqCard | null = null;
  while (i < rows.length) {
    const r = rows[i]!;
    const first = (r[0] ?? '').trim();
    const single = r.filter((c) => c.trim() !== '').length === 1 && first !== '';
    if (single && first === 'Players' && rows[i + 1]?.[0] === 'Name') {
      i += 2;
      while (i < rows.length && !blank(rows[i])) {
        const p = rows[i]!;
        ev.players.push({ name: p[0]!.trim(), index: num(p[1]) });
        i++;
      }
      continue;
    }
    if (single && /^Round \d+$/.test(first)) {
      round = { number: Number(first.split(' ')[1]), groups: [] };
      ev.rounds.push(round);
      group = null;
      card = null;
      i++;
      continue;
    }
    if (single && !round && (rows[i + 1]?.[0] === 'Team' || rows[i + 1]?.[0] === 'Player')) {
      const t: SqTable = { name: first, header: rows[i + 1]!, rows: [] };
      i += 2;
      while (i < rows.length && !blank(rows[i])) { t.rows.push(rows[i]!); i++; }
      ev.tables.push(t);
      continue;
    }
    if (round && r.length >= 2 && first !== '' && rows[i + 1]?.[2] === 'Handicap') {
      const d = parseSqDate(r[1] ?? '');
      group = { course: first, date: d.date, teeTime: d.time, par: [], si: [], cards: [] };
      round.groups.push(group);
      card = null;
      i += 2;
      continue;
    }
    if (group && first === 'S.I.') { group.si = holeCells(r).map(num); i++; continue; }
    if (group && first === 'Par') { group.par = holeCells(r).map(num); i++; continue; }
    if (group && first !== '' && (r[1] ?? '').endsWith(' tee')) {
      card = {
        name: first,
        tee: r[1]!.slice(0, -4).trim(),
        index: num(r[2]),
        format: null,
        playing: null,
        gross: holeCells(r).map((c) => (/^\d+$/.test(c.trim()) ? Number(c) : null)),
        values: [],
      };
      group.cards.push(card);
      i++;
      continue;
    }
    if (card && first === '' && r[1] && card.format === null && !STAT_ROWS.has(r[1].trim())) {
      card.format = r[1].trim();
      card.playing = num(r[2]);
      card.values = holeCells(r).map((c) => c.trim());
      i++;
      continue;
    }
    i++;
  }
  return ev;
}

/** "E" -> 0, "+3" -> 3, "-2" -> -2, "" -> null. */
export function toParValue(s: string): number | null {
  const t = s.trim();
  if (t === 'E') return 0;
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/**
 * Net or gross: Squabbit's Stroke row is the score to par after its strokes. If it ever differs from
 * gross − par, the event was net.
 */
export function detectHandicapMode(ev: SqEvent): 'net' | 'gross' {
  for (const r of ev.rounds) for (const g of r.groups) for (const c of g.cards) {
    for (let h = 0; h < 18; h++) {
      const gross = c.gross[h];
      const par = g.par[h];
      const v = toParValue(c.values[h] ?? '');
      if (gross != null && par != null && v !== null && v !== gross - par) return 'net';
    }
  }
  return 'gross';
}

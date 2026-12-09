/**
 * Export a round (or all my rounds) to share with a coach or an AI golf lab (Stephen, 2026-12-09). Pure and tested.
 * Two formats: plain text (reads well pasted into Claude or a message) and CSV (one row per player per hole).
 * Only the asking player's own hole stats are ever included; partners (when "whole group" is chosen) give scores only.
 */
import { clubLabel } from '@/lib/bag';
import { PENALTY_TYPES, type HoleStats } from '@/lib/golfStats';
import { toParText } from '@/lib/casualRound';

export type ExportFormat = 'text' | 'csv';
export type ExportWho = 'me' | 'group';
export type ExportHole = { number: number; par: number; strokeIndex: number; yards: number | null };
export type ExportPlayer = { name: string; me: boolean; courseHandicap: number | null; gross: (number | null)[]; stats?: (HoleStats | null)[] };
export type ExportRound = {
  date: string; // YYYY-MM-DD
  course: string;
  tee: string; // "Blue"; empty when unknown
  rating: number | null;
  slope: number | null;
  kind: string; // "Everyday round", "Practice round", or the event name
  weather: string | null;
  holes: ExportHole[];
  players: ExportPlayer[];
};

const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
const played = (p: ExportPlayer, holes: ExportHole[]) => holes.filter((_, i) => p.gross[i] != null);

export const PENALTY_LABEL = (k: string) => PENALTY_TYPES.find((t) => t.key === k)?.label ?? k;

/** The stats of one hole as words (empty when nothing was tracked). */
export function statWords(s: HoleStats | null | undefined, par: number): string[] {
  if (!s) return [];
  const out: string[] = [];
  if (s.teeClub) out.push(`tee: ${clubLabel(s.teeClub)}`);
  if (s.fairway && par > 3) out.push(s.fairway === 'hit' ? 'fairway hit' : `fairway missed ${s.fairway}`);
  if (s.fairwayBunker) out.push('fairway bunker');
  if (s.green) out.push(s.green === 'hit' ? 'green in regulation' : `green missed ${s.green}`);
  if (s.sand) out.push('greenside bunker');
  if (s.upDown !== null) out.push(s.upDown ? 'up and down' : 'no up and down');
  if (s.putts !== null) out.push(`${s.putts} putt${s.putts === 1 ? '' : 's'}`);
  if (s.firstPutt !== null) out.push(`first putt ${s.firstPutt} ft`);
  if (s.madePutt !== null && s.putts !== 1) out.push(`holed from ${s.madePutt} ft`);
  if (s.penalties) out.push(`${s.penalties} penalt${s.penalties === 1 ? 'y' : 'ies'}${s.penaltyTypes?.length ? ` (${s.penaltyTypes.map(PENALTY_LABEL).join(', ')})` : ''}`);
  return out;
}

/** Totals for one player's round: score, to par, putts, fairways, greens. */
export function totals(p: ExportPlayer, holes: ExportHole[]) {
  const hs = played(p, holes);
  const gross = sum(p.gross);
  const par = hs.reduce((a, h) => a + h.par, 0);
  const st = (p.stats ?? []).filter((s, i): s is HoleStats => !!s && p.gross[i] != null);
  const putts = st.some((s) => s.putts !== null) ? st.reduce((a, s) => a + (s.putts ?? 0), 0) : null;
  const fw = holes.map((h, i) => (h.par > 3 ? p.stats?.[i]?.fairway ?? null : null)).filter((x) => x !== null);
  const gr = holes.map((_, i) => p.stats?.[i]?.green ?? null).filter((x) => x !== null);
  const pens = st.reduce((a, s) => a + (s.penalties ?? 0), 0);
  return {
    holes: hs.length, gross, par, toPar: gross - par, putts,
    fairways: fw.length ? `${fw.filter((x) => x === 'hit').length}/${fw.length}` : null,
    greens: gr.length ? `${gr.filter((x) => x === 'hit').length}/${gr.length}` : null,
    penalties: st.length ? pens : null,
  };
}

/** Plain text for one round: a header, then each player's holes and totals. */
export function roundText(r: ExportRound): string {
  const lines: string[] = [];
  lines.push(`Golf round: ${r.course}${r.tee ? `, ${r.tee} tees` : ''}`);
  lines.push(`Date: ${r.date} · ${r.kind}`);
  const hc = [r.rating !== null ? `course rating ${r.rating.toFixed(1)}` : null, r.slope !== null ? `slope ${r.slope}` : null, `par ${r.holes.reduce((a, h) => a + h.par, 0)}`, `${r.holes.length} holes`].filter(Boolean);
  lines.push(hc.join(' · '));
  if (r.weather) lines.push(`Weather: ${r.weather}`);
  for (const p of r.players) {
    const t = totals(p, r.holes);
    lines.push('');
    lines.push(`${p.name}${p.me ? ' (me)' : ''}${p.courseHandicap !== null ? `, course handicap ${p.courseHandicap}` : ''}`);
    r.holes.forEach((h, i) => {
      const g = p.gross[i];
      const head = `Hole ${h.number} · par ${h.par}${h.yards ? ` · ${h.yards} yds` : ''} · SI ${h.strokeIndex}: `;
      if (g == null) return lines.push(`${head}not played`);
      const words = statWords(p.stats?.[i], h.par);
      lines.push(`${head}${g} (${toParText(g - h.par)})${words.length ? ` · ${words.join(', ')}` : ''}`);
    });
    const tot = [`Total ${t.gross} (${toParText(t.toPar)}) over ${t.holes} holes`, t.putts !== null ? `${t.putts} putts` : null, t.fairways ? `fairways ${t.fairways}` : null, t.greens ? `greens in regulation ${t.greens}` : null, t.penalties ? `${t.penalties} penalty strokes` : null].filter(Boolean);
    lines.push(tot.join(' · '));
  }
  lines.push('');
  lines.push('Exported from Golf Format Club. Scores are gross strokes; SI = stroke index (1 = hardest hole).');
  return lines.join('\n');
}

export const CSV_HEAD = ['date', 'course', 'tee', 'round', 'rating', 'slope', 'player', 'course_handicap', 'hole', 'par', 'yards', 'stroke_index', 'score', 'to_par', 'tee_club', 'fairway', 'fairway_bunker', 'green', 'greenside_bunker', 'up_and_down', 'putts', 'first_putt_ft', 'holed_putt_ft', 'penalties', 'penalty_types'];

/** A CSV cell: quoted when needed; text starting like a formula gets a ' so spreadsheets don't run it. */
const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const yn = (b: boolean | null | undefined) => (b === null || b === undefined ? null : b ? 'yes' : 'no');

/** CSV rows for rounds (no header): one per player per hole played. */
export function roundRows(r: ExportRound): string[] {
  const out: string[] = [];
  for (const p of r.players) {
    r.holes.forEach((h, i) => {
      const g = p.gross[i];
      if (g == null) return;
      const s = p.stats?.[i] ?? null;
      out.push([
        r.date, r.course, r.tee, r.kind, r.rating?.toFixed(1), r.slope, p.name, p.courseHandicap, h.number, h.par, h.yards, h.strokeIndex, g, g - h.par,
        s?.teeClub ? clubLabel(s.teeClub) : null, h.par > 3 ? s?.fairway : null, yn(s?.fairwayBunker), s?.green, yn(s?.sand), yn(s?.upDown), s?.putts, s?.firstPutt, s?.putts === 1 ? s?.firstPutt : s?.madePutt,
        s?.penalties, s?.penaltyTypes?.map(PENALTY_LABEL).join('; '),
      ].map(cell).join(','));
    });
  }
  return out;
}

export const toCsv = (rounds: ExportRound[]) => [CSV_HEAD.join(','), ...rounds.flatMap(roundRows)].join('\r\n') + '\r\n';

/** Plain text for many rounds (my season): a short summary line per round, then every round in full. */
export function roundsText(rounds: ExportRound[], intro: string[] = []): string {
  const head = [`My golf rounds: ${rounds.length}`, ...intro, ''];
  const list = rounds.map((r) => {
    const t = totals(r.players[0]!, r.holes);
    return `${r.date} · ${r.course}${r.tee ? ` (${r.tee})` : ''} · ${r.kind} · ${t.gross} (${toParText(t.toPar)}) over ${t.holes}${t.putts !== null ? ` · ${t.putts} putts` : ''}`;
  });
  return [...head, ...list, '', ...rounds.map((r) => `----\n${roundText(r)}`)].join('\n');
}

/** A safe file name: "round-2026-12-08-cherokee-ridge.csv". */
export const fileName = (date: string, course: string, ext: 'csv' | 'txt') =>
  `round-${date}-${course.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'golf'}.${ext}`;

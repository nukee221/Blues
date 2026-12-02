/**
 * The matches of a past team cup, typed in from the score sheet (0047). One match a line:
 *   `9:20 | Best ball | Shannon Hagarty & Adam Kim | Stephen Bonuchi & Tim Smith | 1-0`
 * tee time or group | best ball / alt shot / singles | the first team's players | the second team's | points (first-second;
 * "½-½", "0.5-0.5" or "AS" for a halved match) | optional note such as "3&1". Players are split by "&", "," or "/".
 * Pure: names are matched to players by the caller.
 */
export type CupMatchLine = { label: string; segment: 'best_ball' | 'alt_shot' | 'singles' | 'other'; a: string[]; b: string[]; pointsA: number; pointsB: number; note: string | null };

const seg = (s: string): CupMatchLine['segment'] => {
  const t = s.toLowerCase();
  if (/best|four.?ball|fourball/.test(t)) return 'best_ball';
  if (/alt|foursome|shot/.test(t)) return 'alt_shot';
  if (/single/.test(t)) return 'singles';
  return 'other';
};
const num = (s: string) => Number(s.replace('½', '.5').replace(/^\./, '0.'));
const players = (s: string) => s.split(/\s*(?:&|,|\/|\band\b)\s*/i).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);

export function parseCupMatches(text: string): { rows: CupMatchLine[]; bad: string[] } {
  const rows: CupMatchLine[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('|').map((x) => x.trim());
    if (parts.length < 5) { bad.push(line); continue; }
    const [label, segment, a, b, score, note] = parts as [string, string, string, string, string, string?];
    let pa: number, pb: number;
    if (/^(as|halved|½)$/i.test(score)) { pa = 0.5; pb = 0.5; }
    else {
      const m = score.match(/^(\d*(?:\.\d|½)?|½)\s*[-–]\s*(\d*(?:\.\d|½)?|½)$/);
      if (!m) { bad.push(line); continue; }
      pa = num(m[1]!); pb = num(m[2]!);
    }
    const pa2 = players(a), pb2 = players(b);
    if (!label || !pa2.length || !pb2.length || !Number.isFinite(pa) || !Number.isFinite(pb) || pa < 0 || pb < 0 || pa > 4 || pb > 4) { bad.push(line); continue; }
    rows.push({ label: label.slice(0, 30), segment: seg(segment), a: pa2, b: pb2, pointsA: pa, pointsB: pb, note: note ? note.slice(0, 30) : null });
  }
  return { rows, bad };
}

/** Back to text (to edit what is saved). */
export function cupMatchesText(rows: { label: string; segment: string; a: string[]; b: string[]; pointsA: number; pointsB: number; note: string | null }[]): string {
  const name = { best_ball: 'Best ball', alt_shot: 'Alt shot', singles: 'Singles', other: 'Match' } as Record<string, string>;
  const pts = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : `${Math.floor(n)}½`);
  return rows.map((r) => [r.label, name[r.segment] ?? 'Match', r.a.join(' & '), r.b.join(' & '), `${pts(r.pointsA)}-${pts(r.pointsB)}`, ...(r.note ? [r.note] : [])].join(' | ')).join('\n');
}

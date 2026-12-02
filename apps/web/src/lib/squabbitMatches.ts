import { nameKey } from '@/lib/nameMatch';
import type { SqEvent, SqTable } from '@/lib/squabbitCsv';

/**
 * Squabbit match play (Batch 4 step 6c). The "Matchplay" table has one row per player: W / L / AS (halved) per round,
 * blank when the player did not play it, and a total (wins + halves, with Squabbit's tiebreak decimals). The
 * scorecards of a round come in groups; a group's cards pair up in order (two matches can share a group).
 * Squabbit has no pods (the commissioner removed them to give points): pods are read from who played whom before the
 * playoffs, and the playoffs start at the first round from which every loser is out (bar the 3rd-place match) and
 * every winner plays on. Pure: no database.
 */

export type SqMatch = {
  round: number;
  a: string;
  b: string;
  /** 'a' or 'b' won; null when halved or not known. */
  winner: 'a' | 'b' | null;
  halved: boolean;
  /** A card with no scores (or no card at all): the match was not played. */
  forfeit: boolean;
  course: string | null;
  date: string | null;
  stage: 'pod' | 'playoff';
  pod: number | null;
};

type Res = 'W' | 'L' | 'AS' | '';
const asRes = (s: string | undefined): Res => {
  const t = (s ?? '').trim().toUpperCase();
  return t === 'W' || t === 'L' || t === 'AS' ? t : '';
};

/** Per player (nameKey): the result in each round, and the table total. */
function results(t: SqTable): Map<string, { name: string; rounds: Res[]; total: number }> {
  const n = Math.max(0, t.header.length - 2);
  const out = new Map<string, { name: string; rounds: Res[]; total: number }>();
  for (const r of t.rows) {
    const name = (r[0] ?? '').trim();
    if (!name) continue;
    out.set(nameKey(name), { name, rounds: Array.from({ length: n }, (_, i) => asRes(r[i + 1])), total: Number((r[r.length - 1] ?? '').trim()) || 0 });
  }
  return out;
}

/** Every match of the event, in round order, with its stage and pod. */
export function matchesOf(ev: SqEvent, t: SqTable): SqMatch[] {
  const res = results(t);
  const resOf = (name: string, round: number): Res => res.get(nameKey(name))?.rounds[round - 1] ?? '';
  const raw: Omit<SqMatch, 'stage' | 'pod' | 'winner' | 'halved'>[] = [];
  const rounds = Math.max(0, t.header.length - 2, ...ev.rounds.map((r) => r.number));
  for (let rn = 1; rn <= rounds; rn++) {
    const groups = ev.rounds.find((r) => r.number === rn)?.groups ?? [];
    const left: { name: string; played: boolean; course: string; date: string | null }[] = [];
    const seen = new Set<string>();
    for (const g of groups) {
      const cards = g.cards.filter((c) => !seen.has(nameKey(c.name)));
      cards.forEach((c) => seen.add(nameKey(c.name)));
      const played = (i: number) => cards[i]!.gross.some((x) => x != null);
      let i = 0;
      for (; i + 1 < cards.length; i += 2) {
        const [x, y] = [resOf(cards[i]!.name, rn), resOf(cards[i + 1]!.name, rn)];
        const fits = (x === 'W' && y !== 'W') || (y === 'W' && x !== 'W') || (x === 'AS' && y === 'AS') || (x === '' && y === '') || (x === 'L' && y === '') || (x === '' && y === 'L');
        if (!fits) { left.push(...[i, i + 1].map((k) => ({ name: cards[k]!.name, played: played(k), course: g.course, date: g.date }))); continue; }
        raw.push({ round: rn, a: cards[i]!.name, b: cards[i + 1]!.name, forfeit: !played(i) || !played(i + 1), course: g.course, date: g.date });
      }
      if (i < cards.length) left.push({ name: cards[i]!.name, played: played(i), course: g.course, date: g.date });
    }
    // Players with a result but no card this round (forfeits), then pair what is left: a winner with a loser.
    for (const p of res.values()) if (p.rounds[rn - 1] && !seen.has(nameKey(p.name))) left.push({ name: p.name, played: false, course: '', date: null });
    const winners = left.filter((p) => resOf(p.name, rn) === 'W');
    const losers = left.filter((p) => resOf(p.name, rn) !== 'W' && resOf(p.name, rn) !== '');
    for (let k = 0; k < Math.min(winners.length, losers.length); k++) {
      const [w, l] = [winners[k]!, losers[k]!];
      const at = w.course ? w : l;
      raw.push({ round: rn, a: w.name, b: l.name, forfeit: !w.played || !l.played, course: at.course || null, date: at.date });
    }
  }

  // Winners. Both blank (a forfeit Squabbit did not mark): the one whose total has a point more than the results show.
  const counted = (name: string) => (res.get(nameKey(name))?.rounds ?? []).reduce((s, x) => s + (x === 'W' ? 1 : x === 'AS' ? 0.5 : 0), 0);
  const extra = (name: string) => Math.floor((res.get(nameKey(name))?.total ?? 0) + 1e-9) - Math.floor(counted(name) + 1e-9);
  const decided = raw.map((m) => {
    const [x, y] = [resOf(m.a, m.round), resOf(m.b, m.round)];
    if (x === 'AS' && y === 'AS') return { ...m, winner: null, halved: true };
    if (x === 'W' || y === 'L') return { ...m, winner: 'a' as const, halved: false };
    if (y === 'W' || x === 'L') return { ...m, winner: 'b' as const, halved: false };
    const ea = extra(m.a) > 0, eb = extra(m.b) > 0;
    return { ...m, winner: ea && !eb ? ('a' as const) : eb && !ea ? ('b' as const) : null, halved: false };
  });

  const start = playoffStart(decided, rounds);
  const pods = podsOf(decided.filter((m) => m.round < start));
  return decided.map((m) => ({ ...m, stage: m.round >= start ? 'playoff' : 'pod', pod: m.round < start ? (pods.get(nameKey(m.a)) ?? null) : null }));
}

/** The first playoff round (rounds + 1 when there are none). */
export function playoffStart(ms: { round: number; a: string; b: string; winner: 'a' | 'b' | null }[], rounds: number): number {
  if (rounds === 0) return 1;
  const inRound = (r: number) => new Set(ms.filter((m) => m.round === r).flatMap((m) => [nameKey(m.a), nameKey(m.b)]));
  const ok = (s: number) => {
    const later = new Set<string>();
    for (let r = s + 1; r <= rounds; r++) if (!(s === rounds - 1 && r === rounds)) for (const p of inRound(r)) later.add(p);
    const next = inRound(s + 1);
    for (const m of ms.filter((x) => x.round === s && x.winner)) {
      const [w, l] = m.winner === 'a' ? [m.a, m.b] : [m.b, m.a];
      if (later.has(nameKey(l))) return false; // a loser plays on: not a knockout round
      if (!next.has(nameKey(w))) return false; // a winner does not: not a knockout round
    }
    return true;
  };
  let start = rounds;
  while (start > 1 && ok(start - 1)) start--;
  // A single round (or a final alone) is not a playoff when everyone played it.
  return start === 1 ? rounds + 1 : start;
}

/** Pods: groups of players who played each other before the playoffs (numbered 1, 2…); none when everyone is in one. */
export function podsOf(ms: { a: string; b: string }[]): Map<string, number> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  for (const m of ms) {
    const [a, b] = [find(nameKey(m.a)), find(nameKey(m.b))];
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    if (a !== b) parent.set(b, a);
  }
  const roots: string[] = [];
  const out = new Map<string, number>();
  for (const m of ms) for (const p of [nameKey(m.a), nameKey(m.b)]) {
    const r = find(p);
    if (!roots.includes(r)) roots.push(r);
    out.set(p, roots.indexOf(r) + 1);
  }
  return roots.length > 1 ? out : new Map();
}


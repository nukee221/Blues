/** World Cup style pods: round-robin inside each pod, then the top finishers advance to a knockout. */

/** Every pair of the pod plays once (in a stable order). */
export function roundRobin(ids: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push([ids[i]!, ids[j]!]);
  return out;
}

/** A pod match: the winner's id ('a' or 'b' player id), 'halved', or null (not played yet). */
export type PodResult = { a: string; b: string; result: string | 'halved' | null };

export type PodRow = {
  playerId: string;
  played: number;
  won: number;
  halved: number;
  lost: number;
  /** Win 1, halve ½, loss 0. */
  points: number;
  /** Shared by players still tied (needsDecision). */
  position: number;
  /** Tied on points and not split by head to head (or a tie of 3+): the commissioner orders them. */
  needsDecision: boolean;
};

/**
 * Pod standings: most points first. Two players level on points are split by their head-to-head
 * match; a halved or unplayed head to head, or three or more level, is the commissioner's decision
 * (`order`: playerId -> 1, 2, ... within the tie; lower first). Until decided they share a position.
 */
export function podStandings(members: string[], results: PodResult[], order: Record<string, number> = {}): PodRow[] {
  const rows = new Map<string, PodRow>(
    members.map((id) => [id, { playerId: id, played: 0, won: 0, halved: 0, lost: 0, points: 0, position: 0, needsDecision: false }]),
  );
  for (const m of results) {
    const a = rows.get(m.a);
    const b = rows.get(m.b);
    if (!a || !b || m.result === null) continue;
    a.played += 1;
    b.played += 1;
    if (m.result === 'halved') {
      a.halved += 1;
      b.halved += 1;
      a.points += 0.5;
      b.points += 0.5;
    } else {
      const [w, l] = m.result === m.a ? [a, b] : [b, a];
      w.won += 1;
      w.points += 1;
      l.lost += 1;
    }
  }
  const h2h = (x: string, y: string) => results.find((m) => (m.a === x && m.b === y) || (m.a === y && m.b === x))?.result ?? null;

  const byPoints = [...rows.values()].sort((x, y) => y.points - x.points);
  const out: PodRow[] = [];
  let pos = 1;
  for (let i = 0; i < byPoints.length; ) {
    const tied = byPoints.filter((r) => r.points === byPoints[i]!.points);
    i += tied.length;
    let ordered: PodRow[] | null = null;
    if (tied.length === 1) ordered = tied;
    else if (tied.length === 2) {
      const w = h2h(tied[0]!.playerId, tied[1]!.playerId);
      if (w && w !== 'halved') ordered = w === tied[0]!.playerId ? tied : [tied[1]!, tied[0]!];
    }
    if (!ordered && tied.every((r) => order[r.playerId] !== undefined)) {
      ordered = [...tied].sort((x, y) => order[x.playerId]! - order[y.playerId]!);
    }
    if (ordered) ordered.forEach((r, k) => out.push({ ...r, position: pos + k }));
    else for (const r of tied) out.push({ ...r, position: pos, needsDecision: true });
    pos += tied.length;
  }
  return out;
}

/**
 * Knockout seeds from the pods: every pod's winner first, ordered by points (most first), then
 * every pod's runner-up by points, and so on until `advance` players. Equal points keep the pods'
 * order. `blocked` is true while a tie the commissioner must order (needsDecision) sits in a
 * finishing place the seeds reach.
 */
export function podSeeds(pods: PodRow[][], advance: number): { seeds: string[]; blocked: boolean } {
  const seeds: string[] = [];
  let deepest = 0;
  for (let place = 1; seeds.length < advance; place++) {
    const tier = pods.map((rows) => rows[place - 1]).filter((r): r is PodRow => !!r);
    if (tier.length === 0) break;
    deepest = place;
    const ordered = tier.map((r, i) => ({ r, i })).sort((x, y) => y.r.points - x.r.points || x.i - y.i).map((x) => x.r.playerId);
    seeds.push(...ordered.slice(0, advance - seeds.length));
  }
  const blocked = pods.some((rows) => rows.some((r) => r.needsDecision && r.position <= deepest));
  return { seeds, blocked };
}

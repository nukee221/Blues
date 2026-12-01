/**
 * Deal players into `count` pods. 'balanced': sorted by handicap index and dealt in a snake
 * (1st, 2nd, ... then back), so every pod gets a mix. 'random': shuffled, then dealt. Pod sizes
 * differ by at most one.
 */
export function dealPods(
  players: { id: string; index: number | null }[],
  count: number,
  method: 'balanced' | 'random',
  rng: () => number = Math.random,
): string[][] {
  const n = Math.max(1, Math.min(count, players.length));
  const list = [...players];
  if (method === 'random') {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
  } else list.sort((a, b) => (a.index ?? 99) - (b.index ?? 99) || a.id.localeCompare(b.id));
  const pods: string[][] = Array.from({ length: n }, () => []);
  list.forEach((p, i) => {
    const lap = Math.floor(i / n);
    const k = i % n;
    pods[lap % 2 === 0 ? k : n - 1 - k]!.push(p.id);
  });
  return pods;
}

/** "Pod A", "Pod B", ... */
export const podName = (i: number) => `Pod ${String.fromCharCode(65 + (i % 26))}`;

/** Pod points as shown: 1, 1½, ½, 0. */
export function formatPodPoints(n: number): string {
  const whole = Math.floor(n);
  const half = n - whole >= 0.5;
  if (half) return whole === 0 ? '½' : `${whole}½`;
  return String(whole);
}

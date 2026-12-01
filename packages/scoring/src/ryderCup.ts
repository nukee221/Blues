/** Ryder Cup 6-6-6 (docs/formats/ryder-cup.md): Red v Blue. */
export type RcTeam = 'red' | 'blue';
const other = (t: RcTeam): RcTeam => (t === 'red' ? 'blue' : 'red');

/** The team making pick `n` (1-based) in the snake: first team 1, other 2–3, first 4–5, other 6–7, … */
export function snakeTeam(n: number, first: RcTeam): RcTeam {
  if (n <= 1) return first;
  return Math.floor((n - 2) / 2) % 2 === 0 ? other(first) : first;
}

export type RcPick = { playerId: string; team: RcTeam; pickNo: number };
export type DraftState = {
  /** Captain first, then picks in order. */
  red: string[];
  blue: string[];
  /** Registered players not on a team yet, in field order. */
  available: string[];
  nextPick: number;
  /** The team to pick now; null once the draft is done. */
  onClock: RcTeam | null;
  done: boolean;
};

/** The draft so far: captains on their teams, picks in order, who is left and whose turn it is. */
export function draftState(field: string[], captains: { red: string; blue: string }, picks: RcPick[], first: RcTeam): DraftState {
  const ordered = [...picks].sort((a, b) => a.pickNo - b.pickNo);
  const red = [captains.red, ...ordered.filter((p) => p.team === 'red').map((p) => p.playerId)];
  const blue = [captains.blue, ...ordered.filter((p) => p.team === 'blue').map((p) => p.playerId)];
  const taken = new Set([...red, ...blue]);
  const available = field.filter((id) => !taken.has(id));
  const nextPick = ordered.length + 1;
  const done = available.length === 0;
  return { red, blue, available, nextPick, onClock: done ? null : snakeTeam(nextPick, first), done };
}

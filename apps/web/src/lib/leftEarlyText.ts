import { ACT } from '@/lib/actionCodes';

type T = (s: string, vars?: Record<string, string | number>) => string;

/** A refused Left early or Finish, in the player's language (names and holes come in `fields`). */
export function leftEarlyError(t: T, r: { error: string; code?: string; fields?: string[] }): string {
  const [a = '', b = ''] = r.fields ?? [];
  if (r.code === ACT.holesMissing) return t('Not finished. Still needed: {list}', { list: (r.fields ?? []).join(' · ') });
  if (r.code === ACT.laterScore) return t('{name} has a score on {hole}. Choose {hole} or later', { name: a, hole: b });
  if (r.code === ACT.inGame) return t('{name} is in the {game} game. Change or end that game first', { name: a, game: t(b) });
  if (r.code === ACT.noScores) return t('{name} has no scores yet. Use Remove instead', { name: a });
  return t(r.error);
}

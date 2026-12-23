import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/**
 * A card left open through a release still calls these, and Next.js finds an action by its file, its name AND how many
 * inputs it takes. Give one an extra input and every open card stops saving until it is reloaded (practice release,
 * Dec 23, 2026). Need something more? Add a new action beside it.
 */
const inputs = (file: string, name: string) => {
  const m = readFileSync(`src/actions/${file}.ts`, 'utf8').match(new RegExp(`export async function ${name}\\(([^)]*)\\)`));
  return m ? m[1]!.split(',').filter((x) => x.trim()).map((x) => x.trim().split(/[\s:=]/)[0]) : null;
};
it.each([
  ['rounds', 'saveRoundScores', ['roundId', 'entries']],
  ['rounds', 'finishRound', ['roundId', 'finished']],
  ['rounds', 'roundLatest', ['roundId']],
  ['scorecard', 'saveScores', ['code', 'entries']],
] as const)('%s.%s keeps the inputs open cards send', (file, name, want) => {
  expect(inputs(file, name)).toEqual(want);
});

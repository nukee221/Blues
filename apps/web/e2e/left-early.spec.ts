import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer, type FreshPlayer } from './support/players';
import { centralToday } from '../src/lib/home';

/**
 * HQ #34, Left early: the built app on phone-size browsers and the local database (made-up players). Pat has scores
 * through 12, the others through 14.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const shot = async (p: Page, name: string, fullPage = false) => {
  if (!shots) return;
  await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
  await p.screenshot({ path: `${shots}/${name}.png`, fullPage });
};

let owner: FreshPlayer, pat: FreshPlayer, sam: FreshPlayer;
let round = '';
let O = '', P = '', S = '', G = '';
const T0 = Date.now() - 4 * 3600_000;
const fill = async (rp: string, from: number, to: number, skip: number[] = []) => {
  const rows = [];
  for (let hole = from; hole <= to; hole++) if (!skip.includes(hole)) rows.push({ round_player_id: rp, hole, gross: 4, putts: 2, client_ts: new Date(T0 + hole * 14 * 60_000).toISOString() });
  const { error } = await admin.from('casual_scores').insert(rows);
  if (error) throw error;
};
const scoresOf = async (rp: string) => (await admin.from('casual_scores').select('*').eq('round_player_id', rp).order('hole')).data;
const finished = async () => !!(await admin.from('casual_rounds').select('finished_at').eq('id', round).single()).data!.finished_at;
const markAll = async () => {
  const { error } = await admin.from('casual_round_players').update({ left_after_hole: 14, left_at: new Date().toISOString(), left_by: owner.id }).in('id', [O, P, S, G]);
  if (error) throw error;
};

test.beforeEach(async () => {
  [owner, pat, sam] = [await freshPlayer('le1', 'Oz Owner'), await freshPlayer('le2', 'Pat Early'), await freshPlayer('le3', 'Sam Plays')];
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  round = (await admin.from('casual_rounds').insert({ created_by: owner.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, clock_started_at: new Date(T0).toISOString(), pace_minutes: 240 }).select('id').single()).data!.id;
  const { data } = await admin.from('casual_round_players').insert([
    ...[owner, pat, sam].map((p, position) => ({ round_id: round, player_id: p.id, guest_name: null, position })),
    { round_id: round, player_id: null, guest_name: 'Gus Guest', position: 3 },
  ]).select('id, position');
  [O, P, S, G] = [0, 1, 2, 3].map((n) => data!.find((x) => x.position === n)!.id as string) as [string, string, string, string];
  await Promise.all([fill(P, 1, 12), ...[O, S, G].map((rp) => fill(rp, 1, 14))]);
});
test.afterEach(async () => {
  await admin.from('casual_rounds').delete().eq('id', round);
  for (const p of [owner, pat, sam]) if (p) await removePlayer(p);
});
const open = async (browser: Parameters<typeof phoneAs>[0], who: FreshPlayer, path = '') => {
  const context = await phoneAs(browser, baseURL, who.email);
  const p = await context.newPage();
  await p.goto(`/rounds/${round}${path}`);
  return p;
};
const editor = async (p: Page) => {
  await p.getByRole('button', { name: 'Round menu' }).click();
  await p.getByRole('button', { name: 'Edit group' }).click();
  return p.getByRole('region', { name: 'Edit group' });
};

test('the owner marks Pat after 12: the pace moves to 15 on both phones, undo puts it back, no score changes', async ({ browser }) => {
  const before = await scoresOf(P);
  const p = await open(browser, owner);
  await expect(p.getByTestId('hole-timer')).toContainText('Hole 13:');
  await expect(p.getByRole('button', { name: /^Finish round/ })).toBeDisabled();
  await expect(p.getByTestId('still-needed')).toHaveText('Still needed: Oz Owner: 15–18 · Pat Early: 13–18 · Sam Plays: 15–18 · Gus Guest: 15–18');

  const ed = await editor(p);
  await ed.getByRole('button', { name: 'Left early: Pat Early' }).click();
  await expect(ed.getByLabel('What was the last hole they finished?')).toHaveValue('12'); // suggested from the last score
  await expect(ed.getByTestId('left-summary')).toHaveText('Pat Early left after hole 12. Their 12 scores stay. Holes 13–18 stay blank. This won’t count as a full round.');
  await shot(p, 'left-1-question');
  expect((await admin.from('casual_round_players').select('left_after_hole').eq('id', P).single()).data!.left_after_hole).toBeNull(); // not applied yet
  await ed.getByRole('button', { name: 'Mark left early' }).click();
  await expect(p.getByTestId('group-msg')).toHaveText('Pat Early: left after hole 12');
  await expect(ed.getByTestId('left-after')).toHaveText('Left after hole 12');
  await expect(p.getByTestId('hole-timer')).toContainText('Hole 15:');
  await shot(p, 'left-2-marked');
  expect(await scoresOf(P)).toEqual(before);

  // Hole 13 is blank and closed for Pat; hole 12 is not.
  await p.getByRole('button', { name: /^Hole 13(,|$)/ }).click();
  await expect(p.getByLabel('Pat Early score')).toBeDisabled();
  await expect(p.getByRole('button', { name: 'Pat Early plus one' })).toBeDisabled();
  await expect(p.getByLabel('Sam Plays score')).toBeEnabled();
  await expect(p.getByTestId('card-left')).toHaveText('Left after hole 12');
  await p.getByRole('button', { name: /^Hole 12(,|$)/ }).click();
  await expect(p.getByLabel('Pat Early score')).toBeEnabled();

  // Sam's phone: the same pace, the words, and no way to mark or undo.
  const s = await open(browser, sam);
  await expect(s.getByTestId('hole-timer')).toContainText('Hole 15:');
  const his = await editor(s);
  await expect(his.getByTestId('left-after')).toHaveText('Left after hole 12');
  await expect(his.getByRole('button', { name: /Left early|Undo/ })).toHaveCount(0);

  await ed.getByRole('button', { name: 'Undo left early for Pat Early' }).click();
  await expect(p.getByTestId('group-msg')).toHaveText('Pat Early is back in the round');
  await expect(p.getByTestId('hole-timer')).toContainText('Hole 13:');
  expect(await scoresOf(P)).toEqual(before);
});

test('a late score for Pat is kept, shown to the owner in words, and moves nothing; the last hole can be changed', async ({ browser }) => {
  await admin.from('casual_round_players').update({ left_after_hole: 12, left_at: new Date().toISOString(), left_by: owner.id }).eq('id', P);
  // Sam's phone was open and offline before the mark; its score for Pat arrives now.
  await admin.from('casual_scores').insert({ round_player_id: P, hole: 13, gross: 6, client_ts: new Date().toISOString() });
  const p = await open(browser, owner);
  await expect(p.getByTestId('hole-timer')).toContainText('Hole 15:');
  const ed = await editor(p);
  await expect(ed.getByTestId('late-score')).toContainText('Pat Early has a score on 13. Change the last hole?');
  await shot(p, 'left-3-late-score');
  await p.getByRole('button', { name: /^Hole 13(,|$)/ }).click();
  await expect(p.getByLabel('Pat Early score')).toHaveValue('');
  await ed.getByRole('button', { name: 'Change the last hole' }).click();
  await expect(ed.getByLabel('What was the last hole they finished?')).toHaveValue('13');
  await ed.getByRole('button', { name: 'Mark left early' }).click();
  await expect(ed.getByTestId('left-after')).toHaveText('Left after hole 13');
  await expect(ed.getByTestId('late-score')).toHaveCount(0);
  await expect(p.getByLabel('Pat Early score')).toHaveValue('6');
});

test('finishing: a missing score is named on both cards, then the players still playing finish', async ({ browser }) => {
  await admin.from('casual_round_players').update({ left_after_hole: 12, left_at: new Date().toISOString(), left_by: owner.id }).eq('id', P);
  await Promise.all([fill(O, 15, 18), fill(S, 15, 18, [16]), fill(G, 15, 18)]);
  const card = await open(browser, owner, '/card');
  await expect(card.getByTestId('still-needed')).toHaveText('Still needed: Sam Plays: 16');
  await expect(card.getByRole('button', { name: 'Save and finish' })).toBeDisabled();
  await expect(card.getByTestId('whole-left')).toHaveText('Left after 12');
  await expect(card.getByLabel('Pat Early hole 13', { exact: true })).toBeDisabled();
  await expect(card.getByLabel('Pat Early hole 12', { exact: true })).toBeEnabled();
  await shot(card, 'left-4-whole-card', true);

  const p = await open(browser, owner);
  await expect(p.getByTestId('still-needed')).toHaveText('Still needed: Sam Plays: 16');
  await expect(p.getByRole('button', { name: /^Finish round/ })).toBeDisabled();
  await p.getByTestId('still-needed').scrollIntoViewIfNeeded();
  await shot(p, 'left-5-still-needed');

  // Filled on this phone, taken away by nobody: finishes. But a card that lost it meanwhile is refused by name.
  await fill(S, 16, 16);
  await p.reload();
  await expect(p.getByRole('button', { name: 'Finish round', exact: true })).toBeEnabled();
  await admin.from('casual_scores').delete().eq('round_player_id', S).eq('hole', 16);
  await p.getByRole('button', { name: 'Finish round', exact: true }).click();
  await expect(p.getByText('Not finished. Still needed: Sam Plays: 16')).toBeVisible();
  expect(await finished()).toBe(false);

  await card.getByLabel('Sam Plays hole 16', { exact: true }).fill('5');
  await card.getByRole('button', { name: 'Save and finish' }).click();
  await card.waitForURL(`**/rounds/${round}`);
  await expect.poll(finished).toBe(true);
  await expect(card.getByTestId('card-left')).toHaveText('Left after hole 12');

  // Reopened and finished from the phone that was refused before: its old message is gone.
  await admin.from('casual_rounds').update({ finished_at: null }).eq('id', round);
  await expect(p.getByText('Not finished. Still needed: Sam Plays: 16')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Finish round', exact: true })).toBeEnabled({ timeout: 40_000 }); // its 30-second check
  await p.getByRole('button', { name: 'Finish round', exact: true }).click();
  await expect(p.getByRole('button', { name: 'Reopen to fix a score' })).toBeVisible();
  await expect(p.getByText(/^Not finished/)).toHaveCount(0);
});

for (const path of ['', '/card']) {
  test(`everyone left (${path ? 'whole card' : 'hole by hole'}): a separate choice, asked again, closes the round`, async ({ browser }) => {
    await markAll();
    const p = await open(browser, owner, path);
    await expect(p.getByRole('button', { name: /^(Finish round|Save and finish)/ })).toHaveCount(0);
    await expect(p.getByTestId('hole-timer')).toHaveCount(0);
    const end = p.getByRole('region', { name: 'End the round' });
    await end.scrollIntoViewIfNeeded();
    await shot(p, `left-6-everyone-left${path ? '-whole-card' : ''}`);
    const asked: string[] = [];
    p.once('dialog', (d) => { asked.push(d.message()); void d.dismiss(); });
    await end.getByRole('button', { name: 'End the round here' }).click();
    expect(asked).toEqual(['Nobody is still playing. End the round here?']);
    expect(await finished()).toBe(false);
    p.once('dialog', (d) => void d.accept());
    await end.getByRole('button', { name: 'End the round here' }).click();
    await expect.poll(finished).toBe(true);
    await expect(p.getByRole('button', { name: 'Reopen to fix a score' })).toBeVisible();
  });
}

test('in a side game: refused in words; Spanish reads right', async ({ browser }) => {
  await admin.from('casual_round_games').insert({ round_id: round, kind: 'skins', settings: { counts: 'gross', carryover: true, money: 'per_skin', strokes: {}, percent: 100, offLow: false }, stake_cents: 100, created_by: owner.id });
  await admin.from('casual_scores').delete().eq('round_player_id', P).eq('hole', 7);
  const p = await open(browser, owner);
  const ed = await editor(p);
  await ed.getByRole('button', { name: 'Left early: Pat Early' }).click();
  // A skipped hole before that is listed, and never taken as the hole he left on.
  await expect(ed.getByLabel('What was the last hole they finished?')).toHaveValue('12');
  await expect(ed.getByTestId('left-blanks')).toHaveText('Blank before that: 7. You can still fill those in.');
  await ed.getByRole('button', { name: 'Mark left early' }).click();
  // On Pat's own row, where the button was: under the whole panel it would be off the screen.
  const why = ed.getByRole('listitem', { name: 'Pat Early' }).getByTestId('group-msg');
  await expect(why).toHaveText('Pat Early is in the Skins game. Change or end that game first');
  await expect(why).toBeInViewport();
  await shot(p, 'left-8-side-game');

  await admin.from('casual_round_games').delete().eq('round_id', round);
  await p.context().addCookies([{ name: 'gfc-lang', value: 'es', url: baseURL }]);
  await p.reload();
  await p.getByRole('button', { name: 'Menú de ronda' }).click();
  await p.getByRole('button', { name: 'Editar grupo' }).click();
  await p.getByRole('button', { name: 'Se fue antes: Pat Early' }).click();
  await expect(p.getByTestId('left-summary')).toHaveText('Pat Early se fue después del hoyo 12. Sus 11 scores se conservan. Los hoyos 13–18 quedan en blanco. No contará como ronda completa.');
  await shot(p, 'left-7-spanish');
});

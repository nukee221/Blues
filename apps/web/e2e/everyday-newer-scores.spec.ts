import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer, type FreshPlayer } from './support/players';

/**
 * HQ #38: two phones on one everyday round, each its own signed-in browser, the built app and the local database.
 * Everything is read back from casual_scores.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

let ann: FreshPlayer;
let ben: FreshPlayer;
let round = '';
let A = '';
let B = '';
const early = new Date(Date.now() - 3600_000).toISOString();

test.beforeEach(async () => {
  ann = await freshPlayer('newerann', 'Ann Newer');
  ben = await freshPlayer('newerben', 'Ben Newer');
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  round = (await admin.from('casual_rounds').insert({ created_by: ann.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single()).data!.id;
  const { data } = await admin.from('casual_round_players').insert([ann, ben].map((p, position) => ({ round_id: round, player_id: p.id, position }))).select('id, player_id');
  A = data!.find((x) => x.player_id === ann.id)!.id;
  B = data!.find((x) => x.player_id === ben.id)!.id;
  // Holes 1 to 3 are in for both, with everyone's own stats.
  const { error } = await admin.from('casual_scores').insert([A, B].flatMap((rp) => [1, 2, 3].map((hole) => ({ round_player_id: rp, hole, gross: 4, client_ts: early, putts: 2, fairway: 'hit' }))));
  if (error) throw error;
});
test.afterEach(async () => { for (const p of [ann, ben]) if (p) await removePlayer(p); });

const stored = async (rp: string, hole: number) => {
  const { data } = await admin.from('casual_scores').select('gross, putts, fairway').eq('round_player_id', rp).eq('hole', hole);
  expect(data!.length, 'one row per player and hole').toBeLessThanOrEqual(1);
  return data![0] ?? null;
};
const phone = async (browser: Parameters<typeof phoneAs>[0], who: FreshPlayer, path = '') => {
  const context = await phoneAs(browser, baseURL, who.email);
  const p = await context.newPage();
  await p.goto(`/rounds/${round}${path}`);
  return { context, p };
};
/** Type a score on the hole-by-hole card. */
const score = async (p: Page, hole: number, name: string, gross: number) => {
  await p.getByRole('button', { name: new RegExp(`^Hole ${hole}(,|$)`) }).click();
  await expect(p.getByRole('heading', { level: 2 })).toHaveText(`Hole ${hole}`);
  await p.getByLabel(`${name} score`).click();
  await p.keyboard.type(String(gross));
  await p.keyboard.press('Enter');
};

test('a stale Whole card changing another hole keeps the other phone’s correction and the stats', async ({ browser }) => {
  const b = await phone(browser, ben, '/card'); // open before the correction
  await expect(b.p.getByLabel('Ann Newer hole 1', { exact: true })).toHaveValue('4');
  const a = await phone(browser, ann);
  await score(a.p, 1, 'Ann Newer', 7);
  await expect.poll(async () => (await stored(A, 1))?.gross).toBe(7);

  await b.p.getByLabel('Ann Newer hole 2', { exact: true }).fill('5');
  await b.p.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(b.p.getByRole('button', { name: 'Saved ✓' })).toBeVisible();
  expect(await stored(A, 1)).toEqual({ gross: 7, putts: 2, fairway: 'hit' });
  expect(await stored(A, 2)).toEqual({ gross: 5, putts: 2, fairway: 'hit' });
  expect(await stored(B, 1)).toEqual({ gross: 4, putts: 2, fairway: 'hit' });
  await expect(b.p.getByLabel('Ann Newer hole 1', { exact: true })).toHaveValue('7'); // and it now shows it
  await a.context.close(); await b.context.close();
});

test('a putt-only change on a stale Whole card keeps the newer score and the other stats', async ({ browser }) => {
  const b = await phone(browser, ben, '/card');
  await expect(b.p.getByLabel('My putts hole 1', { exact: true })).toHaveValue('2');
  const a = await phone(browser, ann);
  await score(a.p, 1, 'Ben Newer', 6);
  await expect.poll(async () => (await stored(B, 1))?.gross).toBe(6);
  await b.p.getByLabel('My putts hole 1', { exact: true }).fill('3');
  await b.p.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(b.p.getByRole('button', { name: 'Saved ✓' })).toBeVisible();
  expect(await stored(B, 1)).toEqual({ gross: 6, putts: 3, fairway: 'hit' });
  await a.context.close(); await b.context.close();
});

test('Whole card: the answer is lost, the other phone corrects the hole, then the signal returns', async ({ browser }) => {
  const b = await phone(browser, ben, '/card');
  await b.p.getByLabel('Ann Newer hole 4', { exact: true }).fill('5');
  // The save reaches the server; its answer never reaches the phone.
  await b.p.route(`**/rounds/${round}/card`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch().catch(() => {});
    await route.abort();
  });
  await b.p.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await stored(A, 4))?.gross).toBe(5);
  if (process.env.E2E_BASELINE !== '1') await expect(b.p.getByTestId('whole-unsent')).toBeVisible();
  if (shots) await b.p.getByTestId('whole-unsent').scrollIntoViewIfNeeded().then(() => b.p.screenshot({ path: `${shots}/hq38-whole-unsent.png` })).catch(() => {});

  const a = await phone(browser, ann);
  await score(a.p, 4, 'Ann Newer', 8);
  await expect.poll(async () => (await stored(A, 4))?.gross).toBe(8);

  await b.p.unroute(`**/rounds/${round}/card`);
  await b.p.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(b.p.getByTestId('stale-scores')).toContainText('Saved: 8');
  await expect(b.p.getByLabel('Ann Newer hole 4', { exact: true })).toHaveValue('8');
  expect((await stored(A, 4))!.gross).toBe(8);
  await a.context.close(); await b.context.close();
});

test('hole by hole: a score that waited for signal does not undo a later one, and the phone says so', async ({ browser }) => {
  const a = await phone(browser, ann);
  const b = await phone(browser, ben);
  await expect(a.p.getByLabel('Ann Newer score')).toBeEnabled();
  await a.context.setOffline(true);
  await score(a.p, 5, 'Ann Newer', 4);
  await score(a.p, 6, 'Ann Newer', 3); // nobody else touches hole 6
  await a.p.waitForTimeout(300);
  await score(b.p, 5, 'Ann Newer', 6);
  await expect.poll(async () => (await stored(A, 5))?.gross).toBe(6);
  await a.context.setOffline(false);
  await expect.poll(async () => (await stored(A, 6))?.gross, { timeout: 30_000 }).toBe(3);
  expect((await stored(A, 5))!.gross).toBe(6);

  const note = a.p.getByTestId('stale-scores');
  await expect(note).toContainText('Hole 5 · Ann Newer');
  await expect(note).toContainText('Saved: 6 · Yours: 4');
  await a.p.getByRole('button', { name: /^Hole 5(,|$)/ }).click();
  await expect(a.p.getByLabel('Ann Newer score')).toHaveValue('6');
  if (shots) { await note.scrollIntoViewIfNeeded(); await a.p.screenshot({ path: `${shots}/hq38-stale.png` }); }
  // The golfer decides: their number goes in as the newest change.
  await note.getByRole('button', { name: 'Use mine: 4' }).click();
  await expect.poll(async () => (await stored(A, 5))?.gross).toBe(4);
  await expect(note).toHaveCount(0);
  await expect(a.p.getByLabel('Ann Newer score')).toHaveValue('4');
  await a.context.close(); await b.context.close();
});

test('Whole card: Save and finish waits for a refused score, then finishes with every score in', async ({ browser }) => {
  const { error } = await admin.from('casual_scores').insert([A, B].flatMap((rp) => Array.from({ length: 14 }, (_, k) => ({ round_player_id: rp, hole: k + 4, gross: 4, client_ts: early }))));
  if (error) throw error;
  await admin.from('casual_scores').insert({ round_player_id: A, hole: 18, gross: 4, client_ts: early });
  const b = await phone(browser, ben, '/card');
  await b.p.getByLabel('Ben Newer hole 18', { exact: true }).fill('5');
  await b.p.getByLabel('Ann Newer hole 9', { exact: true }).fill('3');
  const a = await phone(browser, ann); // corrects hole 9 later
  await score(a.p, 9, 'Ann Newer', 7);
  await expect.poll(async () => (await stored(A, 9))?.gross).toBe(7);
  const finished = async () => (await admin.from('casual_rounds').select('finished_at').eq('id', round).single()).data!.finished_at;
  await b.p.getByRole('button', { name: 'Save and finish' }).click();
  await expect(b.p.getByTestId('stale-scores')).toContainText('Saved: 7 · Yours: 3');
  await expect(b.p.getByText('Not finished: check the scores listed above first.')).toBeVisible();
  expect(await finished()).toBeNull();
  expect((await stored(B, 18))!.gross).toBe(5);
  expect((await stored(A, 9))!.gross).toBe(7);
  if (shots) { await b.p.getByTestId('stale-scores').scrollIntoViewIfNeeded(); await b.p.screenshot({ path: `${shots}/hq38-whole-stale.png` }); }
  await b.p.getByRole('button', { name: 'OK, keep what is saved' }).click();
  await b.p.getByRole('button', { name: 'Save and finish' }).click();
  await expect.poll(finished).not.toBeNull();
  expect((await stored(A, 9))!.gross).toBe(7);
  await a.context.close(); await b.context.close();
});

test('scores waiting from the hole-by-hole card are shown and sent by the Whole card', async ({ browser }) => {
  const b = await phone(browser, ben);
  await expect(b.p.getByLabel('Ben Newer score')).toBeEnabled();
  // Written the way an older page left them: every stat, no list of changes.
  await b.p.evaluate(([id, rp]) => localStorage.setItem(`hgt_queue_round_${id}`, JSON.stringify([{ playerId: rp, hole: 7, gross: 6, clientTs: new Date().toISOString() }])), [round, B] as const);
  await b.p.goto(`/rounds/${round}/card`);
  await expect(b.p.getByLabel('Ben Newer hole 7', { exact: true })).toHaveValue('6');
  await expect.poll(async () => (await stored(B, 7))?.gross).toBe(6);
  await b.context.close();
});

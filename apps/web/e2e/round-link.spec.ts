import { devices, expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer, type FreshPlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
let owner: FreshPlayer, mate: FreshPlayer;
let round = '';
let rows: string[] = [];

test.beforeEach(async () => {
  [owner, mate] = [await freshPlayer('rl1', 'Oz Owner'), await freshPlayer('rl2', 'Mia Mate')];
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  round = (await admin.from('casual_rounds').insert({ created_by: owner.id, tee_id: tee!.id, play_date: centralToday(), holes: 18 }).select('id').single()).data!.id as string;
  const { data } = await admin.from('casual_round_players').insert([owner, mate].map((p, position) => ({ round_id: round, player_id: p.id, position }))).select('id, position');
  rows = [0, 1].map((n) => data!.find((x) => x.position === n)!.id as string);
  await admin.from('casual_scores').insert(rows.flatMap((rp, k) => [1, 2, 3].map((hole) => ({ round_player_id: rp, hole, gross: 4 + ((hole + k) % 2), client_ts: new Date().toISOString() }))));
});
test.afterEach(async () => {
  await admin.from('casual_rounds').delete().eq('id', round);
  for (const p of [owner, mate]) if (p) await removePlayer(p);
});

test('follow a live round by link: the owner turns it on, family watches signed out, a playing partner stops it', async ({ browser }) => {
  const context = await phoneAs(browser, baseURL, owner.email);
  const p = await context.newPage();
  await p.goto(`/rounds/${round}`);
  await expect(p.getByTestId('follow-on')).toHaveCount(0);
  await p.getByRole('button', { name: 'Round menu' }).click();
  // What it shows is said before it is turned on.
  await expect(p.getByTestId('round-link')).toContainText('see the course, the hole you’re on, and everyone’s names and scores, so they can tell where you are');
  if (shots) await p.screenshot({ path: `${shots}/follow-0-before.png` });
  await p.getByRole('button', { name: 'Let others follow this round' }).click();
  await expect(p.getByTestId('follow-on')).toBeVisible();
  const href = (await p.getByRole('link', { name: 'See what they see' }).getAttribute('href'))!;
  expect(href).toMatch(/^\/follow\/[A-Za-z0-9_-]{32}$/);
  if (shots) {
    await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await p.screenshot({ path: `${shots}/follow-1-owner.png` });
  }

  // Family: another phone, not signed in.
  const guest = await (await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, baseURL } as Parameters<typeof browser.newContext>[0])).newPage();
  await guest.goto(href);
  await expect(guest.getByTestId('follow-now')).toHaveText('On hole 4');
  await expect(guest.getByTestId('follow-line')).toHaveCount(2);
  await expect(guest.getByTestId('follow-line').first()).toContainText('Oz Owner');
  await expect(guest.getByTestId('follow-line').first()).toContainText('thru 3');
  expect(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (shots) await guest.screenshot({ path: `${shots}/follow-2-family.png`, fullPage: true });
  // New scores show by themselves when the page comes back on screen.
  await admin.from('casual_scores').insert(rows.map((rp) => ({ round_player_id: rp, hole: 4, gross: 3, client_ts: new Date().toISOString() })));
  await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(guest.getByTestId('follow-now')).toHaveText('On hole 5');

  // Finished: the final scores stay up, and the group can still stop the link.
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', round);
  await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(guest.getByTestId('follow-now')).toHaveText('Final scores');
  await p.reload();
  await expect(p.getByRole('button', { name: 'Stop the link' })).toBeVisible();
  await admin.from('casual_rounds').update({ finished_at: null }).eq('id', round);

  // The other player sees that it is on, can't make a link of their own, and turns it off.
  const m = await (await phoneAs(browser, baseURL, mate.email)).newPage();
  await m.goto(`/rounds/${round}`);
  await expect(m.getByTestId('follow-on')).toHaveText('Others can follow this round by link');
  await m.getByRole('button', { name: 'Round menu' }).click();
  await m.getByRole('button', { name: 'Stop the link' }).click();
  await expect(m.getByTestId('follow-on')).toHaveCount(0);
  await expect(m.getByRole('button', { name: 'Let others follow this round' })).toHaveCount(0);
  await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(guest.getByTestId('follow-ended')).toBeVisible();
  await expect(guest.getByTestId('follow-line')).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByTestId('follow-ended')).toBeVisible();
  if (shots) await guest.screenshot({ path: `${shots}/follow-3-ended.png` });
});

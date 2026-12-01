import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('TV link: the commissioner makes it, it opens with no sign-in, a new link turns the old one off', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(12);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'TV Classic', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-12', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const codes = ['TVQKM2', 'TVRXP3', 'TVWZN4'];
  for (let gi = 0; gi < 3; gi++) {
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: codes[gi], tee_time: `08:${gi}0` }).select('id').single();
    const four = players!.slice(gi * 4, gi * 4 + 4);
    await admin.from('group_players').insert(four.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));
    const rows = four.flatMap((x, k) => pars.slice(0, 9 + gi * 3).map((par, h) => ({ group_id: g!.id, player_id: x.id, hole: h + 1, gross: par + (h === 0 ? k - 1 : 0) })));
    const { error } = await admin.from('scores').insert(rows);
    if (error) throw error;
  }

  const ctx = await phoneAs(browser, baseURL, 'player01@example.test');
  const page = await ctx.newPage();
  await page.goto(`/admin/events/${ev!.id}`);
  await page.getByRole('button', { name: 'Make TV link' }).click();
  const url = page.getByTestId('tv-url');
  await expect(url).toContainText('/tv/');
  const first = (await url.innerText()).trim();
  if (shots) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await url.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/tv-admin.png` });
  }

  // A TV: wide screen, nobody signed in.
  const tv = await browser.newContext({ baseURL, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const tvPage = await tv.newPage();
  await tvPage.goto(new URL(first).pathname);
  await expect(tvPage.getByRole('heading', { name: 'TV Classic' })).toBeVisible();
  await expect(tvPage.getByLabel('Leaderboard').locator('li')).toHaveCount(12);
  await expect(tvPage.getByRole('link', { name: /sign in/i })).toHaveCount(0);
  if (shots) await tvPage.screenshot({ path: `${shots}/tv-board.png` });

  // New link: the old one stops working.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'New link' }).click();
  await expect(url).not.toHaveText(first);
  const res = await tvPage.goto(new URL(first).pathname);
  expect(res!.status()).toBe(404);

  // Turn off: no link left.
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Make TV link' })).toBeVisible();
  const { count } = await admin.from('tv_links').select('event_id', { count: 'exact', head: true }).eq('event_id', ev!.id);
  expect(count).toBe(0);
  await tv.close();
  await ctx.close();
});

test('TV link: a made-up token is not found', async ({ browser }) => {
  const tv = await browser.newContext({ baseURL });
  const res = await (await tv.newPage()).goto('/tv/not-a-real-token-at-all-xx');
  expect(res!.status()).toBe(404);
  await tv.close();
});

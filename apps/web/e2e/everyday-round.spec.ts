import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];

test('everyday round: start at Goose Pond with a tour player and a guest, score 9 with GPS, finish', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Blue', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const { data: friend } = await admin.from('players').select('id, name, handicap_index').eq('email', 'player06@example.test').single();
  const { data: me } = await admin.from('players').select('id, name, handicap_index').eq('email', 'player05@example.test').single();

  const ctx = await phoneAs(browser, baseURL, 'player05@example.test');
  await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  await ctx.setGeolocation({ latitude: 34.588628, longitude: -86.0807196, accuracy: 4 });
  const p = await ctx.newPage();
  await p.goto('/me');
  await p.getByRole('link', { name: 'Start a round' }).click();
  await chooseCourse(p, 'Goose Pond – Lake Course');
  await p.getByRole('button', { name: /^Blue/ }).first().click();
  await p.getByRole('button', { name: /^Front 9/ }).click();
  await p.getByLabel('Tour player').selectOption(friend!.id);
  await p.getByRole('button', { name: 'Add' }).first().click();
  await p.getByLabel('Guest’s name').fill('Uncle Ray');
  await p.getByRole('button', { name: 'Add' }).last().click();
  await expect(p.getByText('Uncle Ray (guest)')).toBeVisible();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/round-start.png`, fullPage: true });
  }
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();

  // Course handicaps locked in (Evan 15.3, Finn 10.0 on 70.1/125/72, half for 9); the guest has none.
  const ch = (i: number) => Math.round(((i * 125) / 113 + (70.1 - 72)) / 2);
  await expect(p.getByText(`HCP ${ch(Number(me!.handicap_index))}`)).toBeVisible();
  await p.getByRole('region', { name: 'GPS' }).getByRole('button', { name: /GPS distance/ }).click();
  await expect(p.getByTestId('gps-yards')).toHaveText('358');

  // Everyone pars every hole, except the guest's 6 on hole 1.
  for (let h = 1; h <= 9; h++) {
    for (const name of [me!.name, friend!.name, 'Uncle Ray']) await p.getByRole('button', { name: `${name} plus one` }).click();
    if (h === 1) for (let k = 0; k < 2; k++) await p.getByRole('button', { name: 'Uncle Ray plus one' }).click();
    if (h === 1 && shots) await p.screenshot({ path: `${shots}/round-card.png` });
    if (h < 9) await p.getByRole('button', { name: 'Next →' }).click();
  }
  const totals = p.getByRole('region', { name: 'Totals' });
  await expect(totals).toContainText('Uncle Ray38 +2');
  // A 9-hole round: Total and Net only.
  await expect(totals.getByRole('columnheader')).toHaveText(['Player', 'Total', 'Net']);
  const row = (name: string) => totals.getByTestId('totals-row').filter({ hasText: name }).getByRole('cell');
  await expect(row(me!.name)).toHaveText(['36 E', String(36 - ch(Number(me!.handicap_index)))]);
  await expect(row(friend!.name)).toHaveText(['36 E', String(36 - ch(Number(friend!.handicap_index)))]);
  await expect.poll(async () => (await admin.from('casual_scores').select('hole', { count: 'exact', head: true })).count, { timeout: 30000 }).toBe(27);
  await p.getByRole('button', { name: 'Finish round' }).click();
  await expect(p.getByText(/9 holes · finished/)).toBeVisible();
  if (shots) {
    await totals.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/round-finished.png` });
  }

  // On my list, and on the friend's.
  await p.goto('/rounds');
  await expect(p.getByRole('link', { name: /Goose Pond – Lake Course/ })).toContainText('36E');
  const f = await (await phoneAs(browser, baseURL, 'player06@example.test')).newPage();
  await f.goto('/rounds');
  await f.getByRole('link', { name: /Goose Pond – Lake Course/ }).click();
  await expect(f.getByRole('region', { name: 'Totals' })).toContainText('Uncle Ray38 +2');
  await expect(f.getByRole('button', { name: 'Delete round' })).toHaveCount(0);
  // Someone not in the round can't open it.
  const o = await (await phoneAs(browser, baseURL, 'player07@example.test')).newPage();
  const res = await o.goto(f.url());
  expect(res?.status()).toBe(404);
});

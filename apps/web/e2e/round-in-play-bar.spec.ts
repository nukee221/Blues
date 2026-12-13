import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];

// Stephen, Dec 2026: leave the scorecard for another page and a "Round in play · Back to it" bar sits above the
// tabs, like Home's card, and opens on the hole I was on.
test('round in play bar: leave the card, the bar shows the hole, tap it to go back', async ({ browser }) => {
  const { data: me } = await admin.from('players').select('id').eq('email', 'player12@example.test').single();
  await admin.from('casual_rounds').delete().eq('created_by', me!.id);
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Bar Blue', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));

  const ctx = await phoneAs(browser, baseURL, 'player12@example.test');
  const p = await ctx.newPage();
  try {
    await p.goto('/me');
    await expect(p.getByTestId('round-in-play-bar')).toHaveCount(0);
    await p.getByRole('link', { name: 'Start a round' }).click();
    await chooseCourse(p, 'Goose Pond – Lake Course');
    await p.getByRole('button', { name: /^Bar Blue/ }).first().click();
    await p.getByRole('button', { name: /^Front 9/ }).click();
    await p.getByRole('button', { name: 'Tee off' }).click();
    await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    const card = p.url();
    for (let h = 1; h <= 2; h++) await p.getByRole('button', { name: 'Next →' }).click();
    await expect(p.getByRole('heading', { name: 'Hole 3' })).toBeVisible();
    // Not on the round's own page.
    await expect(p.getByTestId('round-in-play-bar')).toHaveCount(0);

    await p.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Me', exact: true }).click();
    await expect(p).toHaveURL(/\/me$/);
    const bar = p.getByTestId('round-in-play-bar');
    await expect(bar).toContainText('Round in play · Hole 3');
    await expect(bar).toContainText('Goose Pond');
    await expect(bar).toContainText('Back to it');
    if (shots) await p.screenshot({ path: `${shots}/round-in-play-bar.png` });

    await bar.click();
    await expect(p).toHaveURL(card);
    await expect(p.getByRole('heading', { name: 'Hole 3' })).toBeVisible();
  } finally {
    await ctx.close();
    await admin.from('casual_rounds').delete().eq('created_by', me!.id);
    await admin.from('tees').delete().eq('id', tee!.id);
  }
});

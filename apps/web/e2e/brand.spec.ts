import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('name: Golf Format Club for the public, the tour or club name for members, renamed by a commissioner', async ({ browser }) => {
  // Signed out, first visit: Golf Format Club.
  const anon = await (await anonymousPhone(browser, baseURL)).newPage();
  await anon.goto('/login');
  await expect(anon.getByTestId('top-name')).toHaveText('Golf Format Club');
  await expect(anon.getByTestId('login-brand')).toHaveText('Golf Format Club');
  await expect(anon.getByTestId('login-club')).toHaveCount(0);
  await expect(anon.getByTestId('app-name')).toHaveText('Golf Format Club');
  if (shots) await anon.screenshot({ path: `${shots}/brand-login-public.png`, fullPage: true });

  // Someone who signed up on their own, no club: Golf Format Club at the top and the bottom.
  const email = `zbrand${Date.now()}@example.test`;
  await admin.from('players').insert({ name: 'Riley Public', email, on_tour: false });
  const ctx = await phoneAs(browser, baseURL, email);
  const pub = await ctx.newPage();
  await pub.goto('/me');
  await expect(pub.getByTestId('top-name')).toHaveText('Golf Format Club');
  await expect(pub.getByTestId('app-name')).toBeVisible();
  if (shots) {
    await pub.addStyleTag({ content: flow });
    await pub.screenshot({ path: `${shots}/brand-public-me.png`, fullPage: true });
  }

  // A tour member: the tour's name at the top; the sign-in page on that phone shows it with Golf Format Club.
  const tctx = await phoneAs(browser, baseURL, 'player05@example.test');
  const t = await tctx.newPage();
  await t.goto('/');
  await expect(t.getByTestId('top-name')).toHaveText('Huntsville Golf Tour');
  await expect(t.getByTestId('app-name')).toHaveText('Golf Format Club');
  await expect.poll(async () => (await tctx.cookies()).find((c) => c.name === 'hgt_club')?.value).toBe(encodeURIComponent('Huntsville Golf Tour'));
  await tctx.clearCookies({ name: /^sb-/ });
  await t.goto('/login');
  await expect(t.getByTestId('login-brand')).toHaveText('Golf Format Club');
  await expect(t.getByTestId('login-club')).toHaveText('Huntsville Golf Tour');
  await expect(t.getByText('Official 2027 season')).toBeVisible();
  if (shots) await t.screenshot({ path: `${shots}/brand-login-tour.png`, fullPage: true });

  // A commissioner renames the tour; tour members see the new name. Then put it back.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin');
  await c.getByLabel('Tour name').fill('Rocket City Golf Tour');
  await c.getByRole('button', { name: 'Save' }).first().click();
  await expect(c.getByRole('status')).toHaveText('Saved.');
  await expect(c.getByTestId('top-name')).toHaveText('Rocket City Golf Tour');
  if (shots) await c.screenshot({ path: `${shots}/brand-admin.png`, fullPage: true });
  await c.getByLabel('Tour name').fill('Huntsville Golf Tour');
  await c.getByRole('button', { name: 'Save' }).first().click();
  await expect(c.getByTestId('top-name')).toHaveText('Huntsville Golf Tour');
});

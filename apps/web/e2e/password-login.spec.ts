import { expect, test } from '@playwright/test';
import { anonymousPhone, phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('password sign-in: set it on Me › Password, then sign in with it (the emailed link still works)', async ({ browser }) => {
  const me = await freshPlayer('pw1', 'Pat Password');
  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
  await p.goto('/me');
  await p.getByRole('link', { name: /Password for signing in/ }).click();
  await p.getByLabel('New password').fill('fairway-2027');
  await p.getByLabel('Type it again').fill('fairway-2028');
  await p.getByRole('button', { name: 'Save password' }).click();
  await expect(p.getByText('The two passwords don’t match')).toBeVisible();
  await p.getByLabel('Type it again').fill('fairway-2027');
  await p.getByRole('button', { name: 'Save password' }).click();
  await expect(p.getByRole('status')).toContainText('Password saved');

  const q = await (await anonymousPhone(browser, baseURL)).newPage();
  await q.goto('/login');
  await q.getByRole('button', { name: 'Sign in with a password' }).click();
  await q.getByLabel('Email').fill(me.email);
  await q.getByLabel('Password').fill('wrong-password');
  await q.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(q.getByText('That email and password don’t match. Try again, or get a sign-in link.')).toBeVisible();
  // An email that isn't on file gets the same answer.
  await q.getByLabel('Email').fill('nobody-here@example.test');
  await q.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(q.getByText('That email and password don’t match. Try again, or get a sign-in link.')).toBeVisible();
  await q.getByLabel('Email').fill(me.email);
  await q.getByLabel('Password').fill('fairway-2027');
  if (shots) await q.screenshot({ path: `${shots}/password-login.png` });
  await q.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(q).not.toHaveURL(/\/login/);
  await q.goto('/me');
  await expect(q.getByText('Pat Password').first()).toBeVisible();
  // Forgot it: back to the emailed link.
  const r = await (await anonymousPhone(browser, baseURL)).newPage();
  await r.goto('/login');
  await r.getByRole('button', { name: 'Sign in with a password' }).click();
  await r.getByRole('button', { name: 'Forgot it? Email me a sign-in link' }).click();
  await expect(r.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();

  await removePlayer(me);
});

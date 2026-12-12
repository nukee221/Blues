import { expect, test } from '@playwright/test';
import { anonymousPhone, phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { magicLinkFor } from './support/mail';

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
  // Forgot it (Dave, Dec 2026): "Forgot password?" emails a link that opens Choose a new password.
  // Each phone its own address: the 5-links-per-10-minutes limit is per address, shared with the other tests.
  const r = await (await anonymousPhone(browser, baseURL)).newPage();
  await r.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.71' });
  await r.goto('/login');
  await r.getByRole('button', { name: 'Sign in with a password' }).click();
  await r.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(r.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await r.getByLabel('Email').fill(me.email);
  if (shots) await r.screenshot({ path: `${shots}/forgot-password.png` });
  const since = Date.now() - 2000;
  await r.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(r.getByRole('status')).toContainText('choose a new password');
  await r.goto(await magicLinkFor(me.email, since)); // same phone: it holds the sign-in cookie the link needs
  await expect(r).toHaveURL(/\/me\/password\?reset=1/);
  await expect(r.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  if (shots) await r.screenshot({ path: `${shots}/choose-new-password.png` });
  await r.getByLabel('New password').fill('back-nine-27');
  await r.getByLabel('Type it again').fill('back-nine-27');
  await r.getByRole('button', { name: 'Save password' }).click();
  await expect(r.getByRole('status')).toContainText('Password saved');
  await r.getByRole('link', { name: 'Go to the app' }).click();
  await expect(r).not.toHaveURL(/\/login|\/password/);

  // The new password works; the old one doesn't; a plain sign-in link goes home as before.
  const t = await (await anonymousPhone(browser, baseURL)).newPage();
  await t.goto('/login');
  await t.getByRole('button', { name: 'Sign in with a password' }).click();
  await t.getByLabel('Email').fill(me.email);
  await t.getByLabel('Password').fill('fairway-2027');
  await t.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(t.getByText('That email and password don’t match. Try again, or get a sign-in link.')).toBeVisible();
  await t.getByLabel('Password').fill('back-nine-27');
  await t.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(t).not.toHaveURL(/\/login/);
  const u = await (await anonymousPhone(browser, baseURL)).newPage();
  await u.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.72' });
  await u.goto('/login');
  await u.getByLabel('Email').fill(me.email);
  const since2 = Date.now() - 2000;
  await u.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(u.getByRole('status')).toBeVisible();
  await u.goto(await magicLinkFor(me.email, since2));
  await expect(u).not.toHaveURL(/\/login|\/password/);

  await removePlayer(me);
});

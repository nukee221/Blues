import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { PHONE } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

/**
 * Mobile trial step 6: signing in inside the app must survive the app being closed. Phones drop "session only"
 * cookies when an app is killed, so the sign-in cookies must carry an expiry. Here: sign in through the real form
 * with the app's user agent, then open a fresh "app" with only the cookies that outlive a restart.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const APP = `${PHONE.userAgent} GolfFormatClubApp/1 (android) build/1`;

test('in the app: sign-in is still there after the app is closed and opened again', async ({ browser }) => {
  const me = await freshPlayer('appsignin', 'Ari App');
  try {
    const made = await admin.auth.admin.createUser({ email: me.email, password: 'green-side-27', email_confirm: true });
    if (made.error) throw made.error;

    const first = await browser.newContext({ ...PHONE, userAgent: APP, baseURL });
    const p = await first.newPage();
    await p.goto('/login');
    await p.getByRole('button', { name: 'Sign in with a password' }).click();
    await p.getByLabel('Email').fill(me.email);
    await p.getByLabel('Password').fill('green-side-27');
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(p).not.toHaveURL(/\/login/);

    const auth = (await first.cookies()).filter((c) => c.name.startsWith('sb-'));
    expect(auth.length).toBeGreaterThan(0);
    // Every sign-in cookie lasts (here: about 400 days), none is "session only" (expires -1).
    for (const c of auth) expect(c.expires * 1000).toBeGreaterThan(Date.now() + 300 * 24 * 3600 * 1000);

    // The app is killed: only cookies with an expiry survive. Open it again.
    const kept = (await first.cookies()).filter((c) => c.expires > 0);
    await first.close();
    const again = await browser.newContext({ ...PHONE, userAgent: APP, baseURL });
    await again.addCookies(kept);
    const q = await again.newPage();
    await q.goto('/me');
    await expect(q).not.toHaveURL(/\/login/);
    await expect(q.getByText('Ari App').first()).toBeVisible();
    await again.close();
  } finally {
    await removePlayer(me);
  }
});

import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

const saved = (p: Page, path: string) =>
  p.evaluate(async (path) => {
    for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) if (new URL(q.url).pathname === path) return true;
    return false;
  }, path);

/**
 * Stephen (Dec 2026): opening the app felt slow. The home screen opens at once from the phone's saved copy, says
 * "Updating…", and swaps in the fresh one; with no signal it says so; logging out wipes the saved copy.
 */
test('home opens from the saved copy, then updates; no signal says so; log out wipes it', async ({ browser }) => {
  const me = await freshPlayer('saved', 'Jordan Saved');
  try {
    const context = await phoneAs(browser, baseURL, me.email);
    const p = await context.newPage();
    await p.goto('/');
    await expect(p.getByRole('heading', { level: 1, name: 'Jordan' })).toBeVisible();
    await expect.poll(() => saved(p, '/'), { timeout: 30_000, message: 'the home screen was never saved' }).toBe(true);

    // Later (the phone's clock says two minutes on), with a new name on the server: the saved screen comes first.
    await admin.from('players').update({ name: 'Morgan Saved' }).eq('id', me.id);
    await p.clock.setFixedTime(Date.now() + 120_000);
    const res = await p.goto('/');
    expect(res?.fromServiceWorker()).toBe(true);
    expect(await res!.text()).toContain('Jordan');
    await expect(p.getByRole('heading', { level: 1, name: 'Morgan' })).toBeVisible();
    await expect(p.getByTestId('saved-screen')).toHaveCount(0);

    // No signal: the last saved screen, and it says so. Signal back: it updates.
    await context.setOffline(true);
    await p.goto('/');
    await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(p.getByTestId('saved-screen')).toHaveText('No signal · showing your last saved screen');
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/saved-screen-offline.png` });
    await context.setOffline(false);
    await expect(p.getByTestId('saved-screen')).toHaveCount(0);
    await expect(p.getByRole('heading', { level: 1, name: 'Morgan' })).toBeVisible();

    // Log out: the saved home screen is gone from this phone.
    await p.clock.setFixedTime(Date.now());
    await p.goto('/me');
    await p.getByRole('button', { name: 'Log out' }).click();
    await expect(p).toHaveURL(/\/login/);
    await expect.poll(() => saved(p, '/')).toBe(false);
  } finally {
    await removePlayer(me);
  }
});

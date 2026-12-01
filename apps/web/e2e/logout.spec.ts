import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('log out: the Me page button ends the session', async ({ browser }) => {
  const page = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Me' })).toBeVisible();
  await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  // the session is gone: a signed-in page sends you back to sign in
  await page.goto('/me');
  await expect(page).toHaveURL(/\/login$/);
});

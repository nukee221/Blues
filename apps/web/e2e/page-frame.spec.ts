import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('page frame follows in-app navigation: admin forms sit on the light card after a dark page', async ({ browser }) => {
  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await page.goto('/events'); // a dark screen, loaded first
  await expect(page.locator('main > .card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Admin' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('main > .card')).toHaveCount(1);
  await page.goto('/admin/events');
  await page.locator('a[href="/admin/events/new"]').click();
  await expect(page.getByRole('heading', { name: 'New event' })).toBeVisible();
  await expect(page.locator('main > .card')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Events' }).click(); // back to a dark screen
  await expect(page.locator('main > .card')).toHaveCount(0);
});

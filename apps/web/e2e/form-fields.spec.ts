import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('event form on a phone: the date boxes are as wide as the other boxes and stay on screen', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await page.goto('/admin/events/new');
  const width = async (label: string) => (await page.getByLabel(label, { exact: true }).first().boundingBox())!;
  const name = await width('Event name');
  const deadline = await width('Registration deadline (Central time)');
  const date = await width('Play date');
  // The round's own row: the label that holds the date box.
  const row = (await page.getByLabel('Play date', { exact: true }).locator('xpath=..').boundingBox())!;
  expect(Math.round(deadline.width)).toBe(Math.round(name.width));
  expect(Math.round(date.width)).toBe(Math.round(row.width));
  const screen = page.viewportSize()!.width;
  expect(deadline.x + deadline.width).toBeLessThanOrEqual(screen);
  expect(date.x + date.width).toBeLessThanOrEqual(screen);
  if (shots) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.getByLabel('Play date').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/form-dates.png` });
  }
});

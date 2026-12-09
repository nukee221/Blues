import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('course map: Goose Pond Lake loaded with elevations; a new course placed by tapping', async ({ browser }) => {
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();

  // Seeded by migration 0060 from Builder's hand match.
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  await c.goto(`/admin/courses/${lake!.id}`);
  await c.getByRole('link', { name: /Course map/ }).click();
  await expect(c.getByText('18 of 18 holes placed.')).toBeVisible();
  await expect(c.getByLabel('Course map').locator('.leaflet-marker-icon')).toHaveCount(36);
  const holes = c.getByRole('region', { name: 'Holes' });
  const row = (n: number) => holes.locator('div.px-3', { has: c.getByText(`Hole ${n}`, { exact: true }) });
  await expect(row(8)).toContainText('172 yds on the map');
  await expect(row(8)).toContainText('Tee 642.3 ft → green 618.1 ft · −24.2 ft · plays like 164');
  await expect(row(14)).toContainText('check: medium match');
  await expect(row(12)).not.toContainText('check:');
  if (shots) {
    await c.getByRole('group', { name: 'Hole' }).getByRole('button', { name: '8 ✓', exact: true }).click();
    await c.addStyleTag({ content: flow });
    await c.waitForTimeout(2500); // imagery
    await c.getByLabel('Course map').screenshot({ path: `${shots}/course-map-lake.png` });
    await c.getByRole('group', { name: 'Hole' }).getByRole('button', { name: '1 ✓', exact: true }).click();
    await c.waitForTimeout(2500);
    await c.getByLabel('Course map').screenshot({ path: `${shots}/course-map-lake-1.png` });
    // Zoomed right in, the green is still sharp (NAIP tiles, not the zoom-16 cache).
    for (let i = 0; i < 2; i++) { await c.getByRole('button', { name: 'Zoom in' }).click(); await c.waitForTimeout(600); }
    await c.waitForTimeout(25000); // USGS NAIP is slow
    await c.getByLabel('Course map').screenshot({ path: `${shots}/course-map-close.png` });
    await holes.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/course-map-holes.png` });
  }

  // A course with no map yet: centre it, then tap tee and green for hole 1.
  const { data: course } = await admin.from('courses').insert({ name: 'Map Test Links' }).select('id').single();
  await c.goto(`/admin/courses/${course!.id}/map`);
  await expect(c.getByRole('heading', { name: 'Find the course' })).toBeVisible();
  await c.getByLabel('Latitude, longitude').fill('34.7304, -86.5861');
  await c.getByRole('button', { name: 'Go', exact: true }).click();
  const map = c.getByLabel('Course map');
  await expect(map.locator('.leaflet-container, .leaflet-pane').first()).toBeAttached();
  await expect(c.getByText('Tap the map to place hole 1’s tee')).toBeVisible();
  await map.click({ position: { x: 60, y: 260 } });
  await expect(c.getByRole('status')).toContainText('Hole 1 tee saved');
  await expect(c.getByText('Tap the map to place hole 1’s green')).toBeVisible();
  await map.click({ position: { x: 250, y: 60 } });
  await expect(c.getByRole('status')).toContainText('Hole 1 green saved');
  await expect(c.getByText('Tap the map to place hole 2’s tee')).toBeVisible();
  await expect(row(1)).toContainText(/\d+ yds on the map/);
  const { data: pts } = await admin.from('course_points').select('kind').eq('course_id', course!.id);
  expect(pts?.length).toBe(2);
  const { data: audit } = await admin.from('audit_log').select('id').eq('entity', 'course_point').eq('entity_id', course!.id);
  expect(audit?.length).toBe(2);
});

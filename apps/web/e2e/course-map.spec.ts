import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';
// Each save looks up the spot's elevation at USGS (up to 8 s, slower in a full run).
const SAVE_MS = 30_000;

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
  await expect(c.getByRole('status')).toContainText('Hole 1 tee saved', { timeout: SAVE_MS });
  await expect(c.getByText('Tap the map to place hole 1’s green')).toBeVisible();
  await map.click({ position: { x: 250, y: 60 } });
  await expect(c.getByRole('status')).toContainText('Hole 1 green saved', { timeout: SAVE_MS });
  await expect(c.getByText('Tap the map to place hole 2’s tee')).toBeVisible();
  await expect(row(1)).toContainText(/\d+ yds on the map/);
  const { data: pts } = await admin.from('course_points').select('kind').eq('course_id', course!.id);
  expect(pts?.length).toBe(2);
  const { data: audit } = await admin.from('audit_log').select('id').eq('entity', 'course_point').eq('entity_id', course!.id);
  expect(audit?.length).toBe(2);
});

// Stephen, Dec 2026: Plantation's map opened at his home ("Use my location" saved it). A course with no spot starts
// next to a course of the same name, and a saved spot miles from its holes moves back onto them on the next save.
test('course map: start next to a same-name course; a spot far from the holes moves back', async ({ browser }) => {
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  const { data: course } = await admin.from('courses').insert({ name: 'Goose Pond – Map Start Test' }).select('id').single();
  const id = course!.id as string;
  try {
    await c.goto(`/admin/courses/${id}/map`);
    await expect(c.getByRole('heading', { name: 'Find the course' })).toBeVisible();
    await c.getByRole('button', { name: /^Start next to Goose Pond/ }).click();
    const map = c.getByLabel('Course map');
    await expect(map.locator('.leaflet-pane').first()).toBeAttached(); // the map is built (a tap before then does nothing)
    await expect(c.getByText('Tap the map to place hole 1’s tee')).toBeVisible();
    // Opening the map there saves nothing; the first tee does.
    expect((await admin.from('courses').select('lat').eq('id', id).single()).data!.lat).toBeNull();
    await map.click({ position: { x: 60, y: 260 } });
    await expect(c.getByRole('status')).toContainText('Hole 1 tee saved', { timeout: SAVE_MS });
    await map.click({ position: { x: 250, y: 60 } });
    await expect(c.getByRole('status')).toContainText('Hole 1 green saved', { timeout: SAVE_MS });
    const spot = async () => (await admin.from('courses').select('lat, lon').eq('id', id).single()).data!;
    const placed = await spot();
    expect(placed.lat).not.toBeNull();

    // "Use my location" at home, 30 miles away: the map still opens on the holes, and the next save moves it back.
    await admin.from('courses').update({ lat: 34.7304, lon: -86.5861 }).eq('id', id);
    await c.reload();
    await expect(c.getByText('Tap the map to place hole 2’s tee')).toBeVisible();
    await expect(map.locator('.leaflet-marker-icon')).toHaveCount(2); // hole 1's tee and green are in view
    await map.click({ position: { x: 120, y: 200 } });
    await expect(c.getByRole('status')).toContainText('Hole 2 tee saved', { timeout: SAVE_MS });
    await expect.poll(async () => Math.abs(Number((await spot()).lat) - Number(placed.lat))).toBeLessThan(0.01);
    const { data: moved } = await admin.from('audit_log').select('after').eq('entity', 'course').eq('entity_id', id);
    expect(JSON.stringify(moved)).toContain('middle of its tees and greens');
  } finally {
    await admin.from('course_points').delete().eq('course_id', id);
    await admin.from('courses').delete().eq('id', id);
  }
});

test('course map outside the US (Panama): the OpenStreetMap drawing, not black USGS photos', async ({ browser }) => {
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  const asked: string[] = [];
  c.on('request', (r) => asked.push(r.url()));
  const { data: course } = await admin.from('courses').insert({ name: 'Tucán Map Test' }).select('id').single();
  await c.goto(`/admin/courses/${course!.id}/map`);
  await c.getByLabel('Latitude, longitude').fill('8.9525, -79.6370');
  await c.getByRole('button', { name: 'Go', exact: true }).click();
  const map = c.getByLabel('Course map');
  await expect(map.locator('img.leaflet-tile').first()).toBeAttached();
  await expect(map.locator('img.leaflet-tile[src^="https://tile.openstreetmap.org/"]').first()).toBeAttached();
  await expect(map.locator('img.leaflet-tile[src*="nationalmap.gov"]')).toHaveCount(0);
  await expect(c.getByTestId('no-photos')).toContainText('Outside the US there are no aerial photos');
  await expect(c.getByText('Map © OpenStreetMap contributors.')).toBeVisible();
  await expect(c.getByTestId('map-sharpening')).toHaveCount(0);
  expect(asked.filter((u) => u.includes('USGSNAIPPlus'))).toEqual([]);
  // Tapping still places holes.
  await map.click({ position: { x: 60, y: 260 } });
  await expect(c.getByRole('status')).toContainText('Hole 1 tee saved', { timeout: SAVE_MS });
  // Or paste a spot copied from the Google Maps app.
  const paste = c.getByLabel(/Or paste hole 1’s green from Google Maps/);
  await paste.fill('hole 1 green');
  await c.getByRole('button', { name: 'Save spot' }).click();
  await expect(c.getByRole('status')).toContainText('That isn’t a spot.');
  await paste.fill('8.95541, -79.63521');
  await c.getByRole('button', { name: 'Save spot' }).click();
  await expect(c.getByRole('status')).toContainText('Hole 1 green saved', { timeout: SAVE_MS });
  await expect(c.getByLabel(/Or paste hole 2’s tee from Google Maps/)).toHaveValue('');
  const { data: green } = await admin.from('course_points').select('lat, lon').eq('course_id', course!.id).eq('hole', 1).eq('kind', 'green').single();
  expect(green).toEqual({ lat: 8.95541, lon: -79.63521 });
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.waitForTimeout(3000); // tiles
    await c.screenshot({ path: `${shots}/course-map-panama.png`, fullPage: true });
  }
});

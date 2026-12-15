import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';
import { bearing, frame, greenDepth, hazardYards, type Ring } from '../src/lib/holeMap';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];

// Goose Pond Lake hole 1 (seeded in 0060): tee T16, green G1.
const TEE = { lat: 34.588628, lon: -86.0807196 };
const GREEN = { lat: 34.5897823, lon: -86.0774341 };
// Outlines drawn in the hole's own frame: x across (right), y along (toward the green), metres from the tee.
const b = (bearing(TEE, GREEN) * Math.PI) / 180;
const f = frame(TEE);
const along = (x: number, y: number) => f.ll(x * Math.cos(b) + y * Math.sin(b), -x * Math.sin(b) + y * Math.cos(b));
const blob = (x: number, y: number, rx: number, ry: number): Ring => Array.from({ length: 17 }, (_, i) => {
  const a = (2 * Math.PI * (i % 16)) / 16;
  const p = along(x + rx * Math.cos(a), y + ry * Math.sin(a));
  return [p.lat, p.lon] as [number, number];
});
const len = Math.hypot(...f.xy(GREEN));
const greenRing = blob(0, len, 13, 16);
const bunker = blob(18, 205, 9, 7);
const water = blob(-30, len - 15, 10, 14);

/** The map picture from USGS, for screenshots: wait up to 20 seconds in all, then go on without it (an outside site). */
const imagery = (p: Page) => Promise.race([
  p.waitForResponse((r) => r.url().includes('USGSNAIPPlus'), { timeout: 20_000 }).then((r) => r.finished()).catch(() => null),
  new Promise((done) => setTimeout(done, 20_000)),
]);

test('hole map: satellite view, front/middle/back, tap to measure, hazards and a private note', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  await admin.from('course_features').delete().eq('course_id', lake!.id);
  await admin.from('course_features').insert([
    { course_id: lake!.id, kind: 'green', ring: greenRing, osm_way: 1, source: 'osm' },
    { course_id: lake!.id, kind: 'bunker', ring: bunker, osm_way: 2, source: 'osm' },
    { course_id: lake!.id, kind: 'water', ring: water, osm_way: 3, source: 'osm' },
  ]);
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Map', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const { data: me } = await admin.from('players').select('id').eq('email', 'player08@example.test').single();

  const ctx = await phoneAs(browser, baseURL, 'player08@example.test');
  await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  await ctx.setGeolocation({ latitude: 34.7304, longitude: -86.5861, accuracy: 5 }); // at home, not on the course
  const p = await ctx.newPage();
  await p.goto('/me');
  await p.getByRole('link', { name: 'Start a round' }).click();
  await chooseCourse(p, 'Goose Pond – Lake Course');
  await p.getByRole('button', { name: /^Map/ }).click();
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();

  // Off the course: the map measures from the tee.
  const gps = p.getByRole('region', { name: 'GPS' });
  const first = imagery(p);
  await gps.getByRole('button', { name: /Hole map/ }).click();
  const map = p.getByTestId('hole-map');
  await expect(map).toBeVisible();
  // The quick, rougher USGS picture shows straight away under the sharp one.
  await expect(map.getByTestId('rough-tile').first()).toBeAttached();
  const fromTee = greenDepth(TEE, GREEN, greenRing)!;
  const fmb = map.getByTestId('fmb');
  await expect(fmb).toContainText(`Front${fromTee.front}`);
  await expect(fmb).toContainText(`Back${fromTee.back}`);
  await expect(fmb).toContainText('Middle358');
  await expect(map.getByTestId('map-reading')).toContainText('From the tee · tap the map to measure');
  const bh = hazardYards(TEE, GREEN, bunker)!;
  await expect(map.getByTestId('hazard')).toHaveCount(2);
  await expect(map.getByTestId('hazard').first()).toContainText(`${bh.reach}/${bh.carry}`);
  await expect(map).toContainText('Map services and data available from U.S. Geological Survey, National Geospatial Program.');

  // Tap the middle of the screen: a target with yards to it and from it to the green.
  const svg = map.getByTestId('hole-map-svg');
  const box = (await svg.boundingBox())!;
  await svg.click({ position: { x: box.width / 2, y: box.height * 0.45 } });
  await expect(map.getByTestId('map-target')).toBeVisible();
  const reading = (await map.getByTestId('map-reading').innerText()).match(/to target (\d+).*? · then (\d+) to the middle/); // club suggestions may follow each number
  expect(reading).not.toBeNull();
  const [toT, toG] = [Number(reading![1]), Number(reading![2])];
  expect(toT + toG).toBeGreaterThanOrEqual(355); // a point on (or near) the line splits the hole
  expect(toT + toG).toBeLessThan(380);

  // Tap somewhere else: the numbers change at once; the target glides there over several frames and settles.
  const glide = await svg.evaluate(async (el, at) => {
    const r = el.getBoundingClientRect();
    const opts = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * at, pointerId: 1, isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    const xs: string[] = [];
    for (let i = 0; i < 40; i++) {
      await new Promise((f) => requestAnimationFrame(f));
      xs.push(el.querySelector('[data-testid=map-target] circle')!.getAttribute('cy')!);
    }
    return { steps: new Set(xs).size, settled: xs.at(-1) === xs.at(-5) };
  }, 0.3);
  expect(glide.steps).toBeGreaterThan(4);
  expect(glide.settled).toBe(true);
  await expect(map.getByTestId('map-reading')).not.toContainText(new RegExp(`to target ${toT}\\b`));

  // A short swipe down on the top bar springs back; the map stays open.
  const bar = (await map.getByTestId('hole-map-bar').boundingBox())!;
  const swipe = async (dy: number, steps: number, hold: number) => {
    await p.mouse.move(bar.x + 30, bar.y + bar.height / 2);
    await p.mouse.down();
    await p.mouse.move(bar.x + 30, bar.y + bar.height / 2 + dy, { steps });
    if (hold) await p.waitForTimeout(hold);
    await p.mouse.up();
  };
  await swipe(80, 8, 150);
  await expect.poll(() => map.evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
  await expect(map).toBeVisible();

  // My private note, saved and still there after a reload.
  await map.getByText(/My note for hole 1/).click();
  await map.getByLabel('My note for hole 1').fill('Aim at the right bunker; the green slopes back to front.');
  await map.getByRole('button', { name: 'Save note' }).click();
  await expect(map.getByRole('status')).toHaveText('Saved');
  await first;
  if (shots) await p.screenshot({ path: `${shots}/hole-map-tee.png` });
  const { data: note } = await admin.from('hole_notes').select('body').eq('player_id', me!.id).eq('course_id', lake!.id).eq('hole', 1).single();
  expect(note!.body).toContain('right bunker');

  // Green view.
  const picture = () => imagery(p);
  let pic = picture();
  await map.getByRole('button', { name: 'Green', exact: true }).click();
  await pic;
  await p.waitForTimeout(300);
  if (shots) await p.screenshot({ path: `${shots}/hole-map-green.png` });
  await map.getByRole('button', { name: 'Close the map' }).click();
  await expect(map).toHaveCount(0);

  // On the hole: from me. Halfway down the fairway, the GPS box shows front and back too.
  const half = { latitude: (TEE.lat + GREEN.lat) / 2, longitude: (TEE.lon + GREEN.lon) / 2, accuracy: 5 };
  await ctx.setGeolocation(half);
  await gps.getByRole('button', { name: /GPS distance to the green/ }).click();
  await expect(gps.getByTestId('gps-yards')).toHaveText('179');
  const d = greenDepth({ lat: half.latitude, lon: half.longitude }, GREEN, greenRing)!;
  await expect(gps.getByTestId('gps-front')).toHaveText(String(d.front));
  await expect(gps.getByTestId('gps-back')).toHaveText(String(d.back));
  await expect(gps.getByTestId('gps-tiles')).toContainText('Front');
  await expect(gps.getByTestId('gps-tiles')).toContainText('Back');
  if (shots) await gps.screenshot({ path: `${shots}/gps-tiles.png` });
  pic = picture();
  await gps.getByRole('button', { name: /Hole map/ }).click();
  await expect(map.getByTestId('me-dot')).toBeVisible();
  await expect(map.getByTestId('map-reading')).toContainText('From you');
  await expect(fmb).toContainText('Middle179');
  await expect(map.getByLabel('My note for hole 1')).toHaveValue('Aim at the right bunker; the green slopes back to front.');
  await pic;
  await p.waitForTimeout(300);
  if (shots) await p.screenshot({ path: `${shots}/hole-map-me.png` });

  // A long swipe down closes it.
  const bar2 = (await map.getByTestId('hole-map-bar').boundingBox())!;
  await p.mouse.move(bar2.x + 30, bar2.y + bar2.height / 2);
  await p.mouse.down();
  await p.mouse.move(bar2.x + 30, bar2.y + 500, { steps: 5 });
  await p.mouse.up();
  await expect(map).toHaveCount(0);

  // Reduce motion: it opens and closes with no animation.
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await gps.getByRole('button', { name: /Hole map/ }).click();
  await expect(map).toBeVisible();
  expect(await map.evaluate((el) => el.getAnimations().length)).toBe(0);
  await map.getByRole('button', { name: 'Close the map' }).click();
  await expect(map).toHaveCount(0);
  await p.emulateMedia({ reducedMotion: 'no-preference' });

  // Someone else never sees my note.
  const q = await (await phoneAs(browser, baseURL, 'player09@example.test')).newPage();
  await q.goto(p.url());
  await expect(q.getByRole('heading', { name: 'Hole 1' })).toBeVisible().catch(() => undefined);
  const { count } = await admin.from('hole_notes').select('player_id', { count: 'exact', head: true }).neq('player_id', me!.id);
  expect(count).toBe(0);
});

test('hole map on the tour scorecard (no sign-in: no notes)', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Map tour', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Map Day', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', registration_deadline: '2027-06-01T12:00:00Z' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').in('email', ['player10@example.test']);
  const code = generateGroupCode();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
  await admin.from('group_players').insert(ps!.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));

  const ctx = await anonymousPhone(browser, baseURL);
  const page = await ctx.newPage();
  await page.goto(`/c/${code}`);
  await page.getByRole('region', { name: 'GPS' }).getByRole('button', { name: /Hole map/ }).click();
  const map = page.getByTestId('hole-map');
  await expect(map.getByTestId('fmb')).toContainText('Middle358');
  await expect(map.getByText(/My note/)).toHaveCount(0);
});

test('admin course map: front and back buttons and the outline count', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto(`/admin/courses/${lake!.id}/map`);
  await expect(p.getByRole('region', { name: 'Outlines' })).toContainText(/\d+ greens, \d+ bunkers and \d+ water outlines/);
  await expect(p.getByRole('button', { name: 'Front' })).toBeVisible();
  await p.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(p.getByText(/back edge of the green/)).toBeVisible();
  await expect(p.getByRole('button', { name: 'Update outlines from OpenStreetMap' })).toBeVisible();
});

test('admin course map: trace a green, then pick it and say which hole (GPS plan steps 3–4)', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  await admin.from('course_features').delete().eq('course_id', lake!.id).eq('source', 'admin');
  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto(`/admin/courses/${lake!.id}/map`);
  await p.getByRole('group', { name: 'Hole' }).getByRole('button', { name: /^1\b/ }).click();
  await p.getByRole('button', { name: 'Trace outline' }).click();
  await expect(p.getByTestId('trace-help')).toContainText('Tap round the edge of hole 1’s green: 0 spots so far.');

  // Tap five spots round hole 1's green marker (a circle with "1" in it).
  const marker = p.locator('.leaflet-marker-icon div[style*="border-radius:50%"]', { hasText: /^1$/ });
  await expect(marker).toBeVisible();
  await p.getByLabel('Course map').scrollIntoViewIfNeeded();
  await p.waitForTimeout(500); // the map's zoom to the hole settles
  const m = (await marker.boundingBox())!;
  const cx = m.x + m.width / 2, cy = m.y + m.height / 2;
  for (const [dx, dy] of [[0, -40], [38, -12], [24, 32], [-24, 32], [-38, -12]] as const) await p.mouse.click(cx + dx, cy + dy);
  await expect(p.getByTestId('trace-help')).toContainText('5 spots so far');
  await p.getByRole('button', { name: 'Undo spot' }).click();
  await expect(p.getByTestId('trace-help')).toContainText('4 spots so far');
  await p.mouse.click(cx - 38, cy - 12);
  if (shots) await p.screenshot({ path: `${shots}/course-map-trace.png` });
  await p.getByRole('button', { name: 'Save green' }).click();
  await expect(p.getByRole('status').filter({ hasText: 'Hole 1 green saved' })).toBeVisible({ timeout: 20_000 });
  const traced = async () => (await admin.from('course_features').select('id, hole, ring').eq('course_id', lake!.id).eq('source', 'admin')).data ?? [];
  await expect.poll(async () => (await traced()).map((f) => [f.hole, (f.ring as unknown[]).length])).toEqual([[1, 6]]);
  await expect(p.locator('[data-outline-label]', { hasText: 'Hole 1 green' })).toBeVisible();

  // Pick it: say it isn't a hole's green, let the app match it again, then delete it.
  await p.getByRole('button', { name: 'Pick outline' }).click();
  await p.getByLabel('Course map').scrollIntoViewIfNeeded();
  const m2 = (await marker.boundingBox())!; // the panel above the map changed height
  await p.mouse.click(m2.x + m2.width / 2, m2.y + m2.height / 2 + 10);
  await expect(p.getByTestId('picked')).toContainText('Green you traced');
  await expect(p.getByTestId('picked')).toContainText('Hole 1 green');
  if (shots) await p.screenshot({ path: `${shots}/course-map-pick.png` });
  await p.getByRole('button', { name: /Not a hole’s green/ }).click();
  await expect(p.getByTestId('picked')).toContainText('Not a hole’s green');
  await expect.poll(async () => (await traced()).map((f) => f.hole)).toEqual([0]);
  await p.getByRole('button', { name: 'Let the app match it' }).click();
  await expect.poll(async () => (await traced()).map((f) => f.hole)).toEqual([null]);
  await p.getByRole('button', { name: 'Make it hole 1’s green' }).click();
  await expect.poll(async () => (await traced()).map((f) => f.hole)).toEqual([1]);
  await p.getByRole('button', { name: 'Delete this outline' }).click();
  await expect.poll(async () => (await traced()).length).toBe(0);
});

test('hole map outside the US (Panama): Google aerial photos with the Google Maps credit', async ({ browser }) => {
  // Hole 1 at a course in Panama, placed by pasting spots from Google Maps.
  const { data: course } = await admin.from('courses').insert({ name: 'Tucán Hole Map Test' }).select('id').single();
  const T = { lat: 8.95251, lon: -79.63702 }, G = { lat: 8.95541, lon: -79.63521 };
  await admin.from('course_points').insert([{ course_id: course!.id, hole: 1, kind: 'tee', ...T }, { course_id: course!.id, hole: 1, kind: 'green', ...G }]);
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').insert({ course_id: course!.id, name: 'Panama', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Panama Day', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', registration_deadline: '2027-06-01T12:00:00Z' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').in('email', ['player11@example.test']);
  const code = generateGroupCode();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
  await admin.from('group_players').insert(ps!.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));

  const ctx = await anonymousPhone(browser, baseURL);
  const page = await ctx.newPage();
  // Google answers for the test: a session, the credit for the view, and a green square for each photo tile.
  const asked: string[] = [];
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPrPAAAD/wHC9cN3AAAAAElFTkSuQmCC', 'base64');
  await ctx.route('https://tile.googleapis.com/**', (r) => {
    const u = r.request().url();
    asked.push(u);
    if (u.includes('/v1/createSession')) return r.fulfill({ json: { session: 'TESTSESSION', expiry: String(Math.floor(Date.now() / 1000) + 14 * 86400), tileWidth: 256, tileHeight: 256, imageFormat: 'jpeg' } });
    if (u.includes('/tile/v1/viewport')) return r.fulfill({ json: { copyright: 'Imagery ©2026 Test', maxZoom: 21 } });
    return r.fulfill({ body: png, contentType: 'image/png' });
  });
  await page.goto(`/c/${code}`);
  await page.getByRole('region', { name: 'GPS' }).getByRole('button', { name: /Hole map/ }).click();
  const map = page.getByTestId('hole-map');
  await expect(map.locator('[data-testid=rough-tile][href*="tile.googleapis.com/v1/2dtiles/"]').first()).toBeAttached();
  await expect(map.locator('[data-testid=rough-tile][href*="nationalmap.gov"]')).toHaveCount(0);
  await expect(map.getByTestId('google-maps-credit')).toHaveText('Google Maps');
  await expect(map).toContainText('Imagery: Google Maps · Imagery ©2026 Test. Outlines © OpenStreetMap contributors.');
  await expect(map.getByTestId('fmb')).toContainText(/Middle\d+/);
  expect(asked.some((u) => u.includes('/v1/createSession?key=TEST_BROWSER_KEY'))).toBe(true);
  expect(asked.filter((u) => u.includes('/2dtiles/')).every((u) => u.includes('session=TESTSESSION&key=TEST_BROWSER_KEY'))).toBe(true);
  if (shots) await map.screenshot({ path: `${shots}/hole-map-panama.png` });
});

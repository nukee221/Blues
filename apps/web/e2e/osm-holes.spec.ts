import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('course map: OpenStreetMap hole lines place every empty tee and green after a preview (Cherokee-style)', async ({ browser }) => {
  // A course OSM has numbered holes for (test/fixtures/overpass-course.json, read with OSM_FAKE=1).
  const { data: course } = await admin.from('courses').insert({ name: 'OSM Lines Test', lat: 34.42, lon: -86.565 }).select('id').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: course!.id, name: 'Blue', rating: 71, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: tee!.id, number: i + 1, par: 4, stroke_index: i + 1 })));
  // Hole 1's tee was placed by hand: it stays.
  await admin.from('course_points').insert({ course_id: course!.id, hole: 1, kind: 'tee', lat: 34.4116, lon: -86.5701 });

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/courses/${course!.id}/map`);
  await c.getByRole('button', { name: 'Bring in outlines from OpenStreetMap' }).click();
  const pv = c.getByRole('region', { name: 'Hole positions from OpenStreetMap' });
  await expect(pv).toContainText('OpenStreetMap has 17 numbered holes: a tee and a green for each, each with its green outline.');
  await expect(pv).toContainText('Drawn twice (another course nearby), left for you to place: hole 18.');
  await expect(pv.getByTestId('osm-par-warning')).toHaveText('Check the numbering: OpenStreetMap’s par differs from the card on hole 5 (3 vs 4).');
  await expect(pv.getByRole('listitem').first()).toContainText('adds the green');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await pv.screenshot({ path: `${shots}/osm-holes-preview.png` });
  }
  const { count: before } = await admin.from('course_points').select('hole', { count: 'exact', head: true }).eq('course_id', course!.id);
  expect(before).toBe(1); // nothing placed until confirmed
  await pv.getByRole('button', { name: 'Use these for 17 holes' }).click();
  await expect(c.getByText('Placed 33 tee and green points from OpenStreetMap (1 already placed, kept). Check them on the map; tap to move any. 33 elevations didn’t come back from USGS: tap “Look up missing elevations”.')).toBeVisible(); // OSM_FAKE: no USGS

  const { data: pts } = await admin.from('course_points').select('hole, kind, lat, lon, confidence').eq('course_id', course!.id);
  expect(pts).toHaveLength(34);
  expect(pts!.find((p) => p.hole === 1 && p.kind === 'tee')).toMatchObject({ lat: 34.4116, lon: -86.5701, confidence: null });
  expect(pts!.find((p) => p.hole === 2 && p.kind === 'green')).toMatchObject({ confidence: 'medium' });
  const { count: greens } = await admin.from('course_features').select('id', { count: 'exact', head: true }).eq('course_id', course!.id).eq('kind', 'green');
  expect(greens).toBe(19);

  await admin.from('courses').delete().eq('id', course!.id);
});

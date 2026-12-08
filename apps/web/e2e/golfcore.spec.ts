import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';
const fx = JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'golfcore.json'), 'utf8'));

test('GolfCore check: compare per tee, protected tee only gets yards, add a new tee, par/SI flagged not applied, linked', async ({ browser }) => {
  const pars = fx.pars as number[];
  const si = fx.si as number[];
  const { data: course } = await admin.from('courses').insert({ name: 'Sunset Landing Test' }).select('id').single();
  const tee = async (name: string, siList: number[]) => {
    const { data: t } = await admin.from('tees').insert({ course_id: course!.id, name, rating: 72, slope: 113, par: 72 }).select('id').single();
    await admin.from('holes').insert(pars.map((par, i) => ({ tee_id: t!.id, number: i + 1, par, stroke_index: siList[i] })));
    return t!.id as string;
  };
  const blue = await tee('Blue', si);
  const red = await tee('Red', [11, ...si.slice(1, 4), 5, ...si.slice(5)]); // holes 1 and 5 swap stroke index
  // Blue was played in a final tour event, on a signed card: protected.
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'GolfCore Past Event', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'gross' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: blue, play_date: '2027-04-01', kind: 'stroke' }).select('id').single();
  await admin.from('groups').insert({ round_id: rd!.id, locked: true, signed_at: new Date().toISOString() });

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin/courses');
  await c.getByRole('link', { name: 'Check courses with GolfCore' }).click();
  await expect(c.getByTestId('gc-course').filter({ hasText: 'Sunset Landing Test' })).toContainText('72.0/113 placeholder rating · no yards');
  await c.getByTestId('gc-course').filter({ hasText: 'Sunset Landing Test' }).click();
  await expect(c.getByLabel('Search GolfCore for')).toHaveValue('Sunset Landing Test');
  await c.getByRole('button', { name: 'Find on GolfCore (1 lookup)' }).click();
  await c.getByRole('list', { name: 'GolfCore results' }).getByRole('link', { name: /Sunset Landing Golf Course/ }).click();

  const blueBox = c.getByRole('region', { name: 'Tee Blue' });
  await expect(blueBox.getByTestId('gc-protected')).toContainText('Used in a final tour event');
  await expect(blueBox.getByText(/^Rating/)).toHaveCount(0);
  const redBox = c.getByRole('region', { name: 'Tee Red' });
  await expect(redBox.getByTestId('gc-parsi')).toContainText('holes 1, 5');
  await expect(redBox).toContainText('GolfCore Red (women): 70.1/118');

  await blueBox.getByTestId('gc-fill').getByRole('checkbox').check();
  await redBox.getByText('Rating 72.0 →').click();
  const addBlue = c.getByTestId('gc-add').filter({ hasText: /^Blue/ });
  await expect(addBlue).toContainText('The old “Blue” becomes “Blue (old import)”');
  await addBlue.getByRole('checkbox').check();
  await expect(c.getByText('Black: can’t add (No rating or slope)')).toBeVisible();
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/golfcore-review.png`, fullPage: true });
  }
  await c.getByRole('button', { name: 'Save ticked changes' }).click();
  await expect(c.getByRole('status')).toHaveText('Saved: 3 tees changed, linked to GolfCore');

  // The protected tee kept its numbers and past round; only yards were filled. It was renamed for the new tee.
  const { data: oldBlue } = await admin.from('tees').select('name, rating, slope, holes(number, yards, stroke_index)').eq('id', blue).single();
  expect(oldBlue).toMatchObject({ name: 'Blue (old import)', rating: 72, slope: 113 });
  expect((oldBlue!.holes as { yards: number | null }[]).every((h) => h.yards !== null)).toBe(true);
  const { data: newBlue } = await admin.from('tees').select('rating, slope, par, yards, holes(number)').eq('course_id', course!.id).eq('name', 'Blue').single();
  expect(newBlue).toMatchObject({ rating: 69.7, slope: 114, par: 72, yards: 6500 });
  expect((newBlue!.holes as unknown[]).length).toBe(18);
  // Red: rating applied; its stroke index on hole 1 is not, because that wasn't ticked.
  const { data: redRow } = await admin.from('tees').select('rating, slope, holes(number, stroke_index)').eq('id', red).single();
  expect(redRow).toMatchObject({ rating: 70.1, slope: 113 });
  expect((redRow!.holes as { number: number; stroke_index: number }[]).find((h) => h.number === 1)!.stroke_index).toBe(11);
  const { data: linked } = await admin.from('courses').select('golfcore_slug, golfcore_url').eq('id', course!.id).single();
  expect(linked).toEqual({ golfcore_slug: 'sunset-landing-gc', golfcore_url: 'https://www.golfcore.org/courses/sunset-landing-gc/' });
  const { data: log } = await admin.from('audit_log').select('after').eq('entity_id', course!.id).eq('after->>action', 'golfcore_import').single();
  expect(log!.after).toMatchObject({ slug: 'sunset-landing-gc' });
  // Linked: opening it again goes straight to the comparison, with the credit link.
  await c.goto(`/admin/courses/golfcore?course=${course!.id}`);
  await expect(c.getByRole('link', { name: 'GolfCore' })).toHaveAttribute('href', 'https://www.golfcore.org/courses/sunset-landing-gc/');

  await admin.from('events').delete().eq('id', ev!.id);
  await admin.from('courses').delete().eq('id', course!.id);
});

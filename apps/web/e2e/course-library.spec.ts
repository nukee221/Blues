import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('course library: both lists checked, added straight into the app, closed courses hidden but kept', async ({ browser }) => {
  // A course added by hand that neither list has (made up): the commissioner is asked whether it is still open.
  const { data: old } = await admin.from('courses').insert({ name: 'Old Mill Golf Course', lat: 34.75, lon: -86.6 }).select('id').single();
  const { data: oldTee } = await admin.from('tees').insert({ course_id: old!.id, name: 'White', rating: 70, slope: 120, par: 72 }).select('id').single();
  await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: oldTee!.id, number: i + 1, par: 4, stroke_index: i + 1 })));

  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto('/admin/courses');
  await p.getByRole('link', { name: 'Course library (state by state)' }).click();
  await expect(p.getByRole('heading', { name: 'Course library' })).toBeVisible();
  await expect(p.getByTestId('library-part')).toHaveCount(15); // Alabama 7, Panama 1, Georgia 7
  await expect(p.getByTestId('library-part').filter({ hasText: 'Panama 1: All of Panama' })).toContainText(/checked|starts Dec 13/);
  await expect(p.getByTestId('library-part').filter({ hasText: 'Georgia 1: Savannah and the coast' })).toContainText('starts Jan 4');

  // First run: the parts due within 3 days fill their lists (both lists) and wait for the commissioner's OK: no lookups.
  await p.getByRole('button', { name: 'Run now' }).click();
  await expect(p.getByRole('status')).toContainText(/new names · checked 0, added 0/);
  await p.goto('/admin/courses/library?part=AL:1');
  const rows = p.getByTestId('library-row');
  const row = (n: string) => rows.filter({ hasText: n });
  const al1 = p.getByTestId('library-part').filter({ hasText: 'Alabama 1: Huntsville area' });
  await expect(al1).toContainText('waiting for your OK');
  await expect(p.getByTestId('library-part').filter({ hasText: 'Alabama 2: North' })).toContainText('waiting for your OK'); // due Dec 14
  await expect(row('Cherokee Ridge Country Club')).toContainText('Waiting for your OK');
  // He takes one off the list (closed, a range or a duplicate), puts it back, takes it off again, then starts the part.
  await p.getByRole('button', { name: 'Remove: Woodland Hills Golf Course' }).click();
  await expect(row('Woodland Hills Golf Course')).toContainText('Removed');
  await p.getByRole('button', { name: 'Put back: Woodland Hills Golf Course' }).click();
  await expect(row('Woodland Hills Golf Course')).toContainText('Waiting for your OK');
  await p.getByRole('button', { name: 'Remove: Woodland Hills Golf Course' }).click();
  await expect(row('Woodland Hills Golf Course')).toContainText('Removed');
  // A new name, or one club that is really two courses (Stephen, 2026-12-13: The Shoals – Fighting Joe and Schoolmaster).
  await p.getByRole('button', { name: 'New name: Canebrake Club' }).click();
  await p.getByLabel('New name for Canebrake Club').fill('Canebrake – North\nCanebrake – South');
  await p.getByRole('button', { name: 'Save new name' }).click();
  await expect(rows.filter({ hasText: /^Canebrake Club/ })).toContainText('Removed');
  await expect(rows.filter({ hasText: /^Canebrake Club/ })).toContainText('New name: Canebrake – North · Canebrake – South');
  await expect(rows.filter({ hasText: /^Canebrake – North/ })).toContainText('Waiting for your OK');
  await expect(rows.filter({ hasText: /^Canebrake – South/ })).toContainText('Was Canebrake Club');
  if (shots) await p.screenshot({ path: `${shots}/course-library-review.png`, fullPage: true });
  await p.getByRole('button', { name: 'List looks right: start Alabama 1' }).click();
  await expect(row('Cherokee Ridge Country Club')).toContainText(/^(?!.*your OK).*Waiting/);

  // Then the courses on both lists are looked up first.
  await p.getByRole('button', { name: 'Run now' }).click();
  await expect(p.getByRole('status')).toContainText(/checked 4, added 0/);
  await expect(row('Cherokee Ridge Country Club')).toContainText('Already here');
  await expect(row('Cherokee Ridge Country Club')).toContainText('Union Grove · Both lists · public');
  await expect(row('Goose Pond Colony – Lake')).toContainText('Already here'); // the hand-added Goose Pond, now linked
  await expect(row('Hampton Cove – Highlands')).toContainText('Not in the course database');
  await expect(row('Hidden Creek Golf Course')).toContainText('Map only');
  await expect(row('Hidden Creek Golf Course')).toContainText('Waiting');
  const { data: goose } = await admin.from('courses').select('gcapi_id, state').eq('name', 'Goose Pond – Lake Course').single();
  expect(goose).toEqual({ gcapi_id: 'vrv2g9ze', state: 'AL' });

  // Finish the part (no more lookups needed here) except the map-only course, then run again: it's added.
  await admin.from('course_library').update({ status: 'no_match' }).eq('status', 'queued').neq('name', 'Hidden Creek Golf Course');
  await p.getByRole('button', { name: 'Run now' }).click();
  await expect(p.getByRole('status')).toContainText(/checked [12], added 1/); // a Panama list course may be looked up too (Panama starts Dec 13)
  await p.goto('/admin/courses/library?part=AL:1'); // Panama (started Dec 13) is the latest part, so open Alabama 1
  await expect(row('Hidden Creek Golf Course')).toContainText('Added');
  await expect(row('Woodland Hills Golf Course')).toContainText('Removed'); // never looked up
  const { data: wh } = await admin.from('course_library').select('calls').eq('name', 'Woodland Hills Golf Course').single();
  expect(wh!.calls).toBe(0);
  const { data: hc } = await admin.from('courses').select('id, gcapi_id, added_by, tees(id)').eq('name', 'Hidden Creek Golf Course').single();
  expect(hc!.gcapi_id).toBe('hc000001');
  expect(hc!.added_by).toBeNull();
  expect(hc!.tees.length).toBeGreaterThan(0);
  const { data: calls } = await admin.from('course_library').select('calls');
  expect(((calls ?? []) as { calls: number }[]).reduce((a, r) => a + r.calls, 0)).toBeLessThanOrEqual(20);

  const { data: range } = await admin.from('courses').insert({ name: 'Madison Golf Center', lat: 34.7, lon: -86.75 }).select('id').single();
  // A part already started follows list changes (Stephen, 2026-12-13): closed and renamed names leave, a new name is queued.
  await admin.from('course_library').insert([
    { state: 'AL', part: 1, name: 'Arab Country Club', source: 'list', status: 'no_match' },
    { state: 'AL', part: 1, name: 'Goosepond Plantation Golf Course', source: 'osm', status: 'no_match' },
    { state: 'AL', part: 1, name: 'Madison Golf Center', source: 'list', status: 'added', course_id: range!.id },
  ]);
  await admin.from('course_library').delete().eq('state', 'AL').eq('part', 1).eq('name', 'Big Spring Lake Golf Club');
  await p.getByRole('button', { name: 'Run now' }).click();
  await expect(p.getByRole('status')).toBeVisible();
  await p.goto('/admin/courses/library?part=AL:1');
  await expect(row('Big Spring Lake Golf Club')).toBeVisible();
  await expect(rows.filter({ hasText: 'Arab Country Club' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'Goosepond Plantation' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'Madison Golf Center' })).toHaveCount(0);
  const { data: rangeNow } = await admin.from('courses').select('closed_at').eq('id', range!.id).single();
  expect(rangeNow!.closed_at).not.toBeNull(); // a driving range the library added: closed, not deleted
  await admin.from('courses').delete().eq('id', range!.id);

  // Still open? Neither list found Old Mill: mark it closed. It leaves Start a round; its rounds would stay.
  const still = p.getByRole('region', { name: 'Still open?' });
  await expect(still).toContainText('Old Mill Golf Course');
  if (shots) await p.screenshot({ path: `${shots}/course-library.png`, fullPage: true });
  await still.getByRole('button', { name: 'Mark closed: Old Mill Golf Course' }).click();
  await expect(p.getByRole('region', { name: 'Closed courses' })).toContainText('Old Mill Golf Course');

  const q = await (await phoneAs(browser, baseURL, 'player11@example.test')).newPage();
  await q.goto('/rounds/new');
  await q.getByLabel('Find a course').fill('Old Mill');
  await expect(q.getByRole('list', { name: 'Courses' })).not.toContainText('Old Mill');
  await chooseCourse(q, 'Hidden Creek Golf Course');
  if (shots) await q.screenshot({ path: `${shots}/course-library-finder.png` });

  // Reopen puts it back.
  await p.getByRole('region', { name: 'Closed courses' }).getByRole('button', { name: 'Reopen: Old Mill Golf Course' }).click();
  await expect(p.getByRole('region', { name: 'Closed courses' })).toHaveCount(0);

  // Same course, two spellings (Stephen, 2026-12-13: Burningtree): a hand-added course merges with the one the library added.
  // The library's copy is kept with the hand-added name; the old tee moves over and its rounds stay.
  const { data: twin } = await admin.from('courses').insert({ name: 'Hiddencreek Golf Course', lat: 34.7, lon: -86.6 }).select('id').single();
  const { data: twinTee } = await admin.from('tees').insert({ course_id: twin!.id, name: 'Blue', rating: 71, slope: 125, par: 72 }).select('id').single();
  await p.reload();
  const card = p.getByTestId('still-open').filter({ hasText: 'Hiddencreek Golf Course' });
  await expect(card.getByLabel('Same course as (for Hiddencreek Golf Course)')).toHaveValue(/.+/);
  await card.getByLabel('Same course as (for Hiddencreek Golf Course)').selectOption({ label: 'Hidden Creek Golf Course' });
  await card.getByRole('button', { name: 'Merge: Hiddencreek Golf Course' }).click();
  await expect(p.getByTestId('still-open').filter({ hasText: 'Hiddencreek' })).toHaveCount(0);
  const { data: merged } = await admin.from('courses').select('name, gcapi_id').eq('id', hc!.id).single();
  expect(merged).toEqual({ name: 'Hiddencreek Golf Course', gcapi_id: 'hc000001' });
  const { data: movedTee } = await admin.from('tees').select('course_id').eq('id', twinTee!.id).single();
  expect(movedTee!.course_id).toBe(hc!.id);
  // Its own course (Stephen, 2026-12-13: Gunter's Landing is not Sunset Landing): a half match isn't picked for you, and
  // "Keep, it's open" takes it off the list.
  const { data: own } = await admin.from('courses').insert({ name: 'Twin Ponds Golf Course', lat: 34.62, lon: -86.56 }).select('id').single();
  await p.reload();
  const card3 = p.getByTestId('still-open').filter({ hasText: /^Twin Ponds Golf Course/ });
  await expect(card3.getByLabel('Same course as (for Twin Ponds Golf Course)')).toHaveValue('');
  await expect(card3.getByRole('button', { name: 'Merge: Twin Ponds Golf Course' })).toBeDisabled();
  await card3.getByRole('button', { name: "Keep, it's open: Twin Ponds Golf Course" }).click();
  await expect(p.getByTestId('still-open').filter({ hasText: /^Twin Ponds Golf Course/ })).toHaveCount(0);
  const { data: kept } = await admin.from('course_library').select('status, course_id').eq('name', 'Twin Ponds Golf Course').single();
  expect(kept).toEqual({ status: 'linked', course_id: own!.id });
  await admin.from('courses').delete().eq('id', own!.id);
  // No copy in the library: the name is just linked.
  const { data: solo } = await admin.from('courses').insert({ name: 'Twinlakes Golf Course', lat: 34.6, lon: -86.55 }).select('id').single();
  await p.reload();
  const card2 = p.getByTestId('still-open').filter({ hasText: 'Twinlakes Golf Course' });
  await card2.getByLabel('Same course as (for Twinlakes Golf Course)').selectOption({ label: 'Twin Lakes Golf Course' });
  await card2.getByRole('button', { name: 'Merge: Twinlakes Golf Course' }).click();
  await expect(p.getByTestId('still-open').filter({ hasText: 'Twinlakes' })).toHaveCount(0);
  const { data: tl } = await admin.from('course_library').select('status, course_id').eq('name', 'Twin Lakes Golf Course').single();
  expect(tl).toEqual({ status: 'linked', course_id: solo!.id });
  await admin.from('courses').delete().in('id', [twin!.id, solo!.id]);

  // A course already found has a new name (Stephen, 2026-12-13: Cullman Golf Course): the app course takes it.
  await p.goto('/admin/courses/library?part=AL:1');
  await p.getByRole('button', { name: 'New name: Hidden Creek Golf Course' }).click();
  await p.getByLabel('New name for Hidden Creek Golf Course').fill('Hidden Creek Links');
  await p.getByRole('button', { name: 'Save new name' }).click();
  await expect(rows.filter({ hasText: /^Hidden Creek Golf Course/ })).toContainText('Now called Hidden Creek Links');
  const { data: renamed } = await admin.from('courses').select('name').eq('id', hc!.id).single();
  expect(renamed!.name).toBe('Hidden Creek Links');

  // Any course can be removed, even one already found (Stephen, 2026-12-13: Golf Panama): hidden from Start a round, Put back reopens it.
  await p.getByRole('button', { name: 'Remove: Hidden Creek Golf Course' }).click();
  await expect(rows.filter({ hasText: /^Hidden Creek Golf Course/ })).toContainText('Removed by the commissioner');
  await expect.poll(async () => (await admin.from('courses').select('closed_at').eq('id', hc!.id).single()).data!.closed_at).not.toBeNull();
  await p.getByRole('button', { name: 'Put back: Hidden Creek Golf Course' }).click();
  await expect(rows.filter({ hasText: /^Hidden Creek Golf Course/ })).not.toContainText('Removed by the commissioner');
  await expect.poll(async () => (await admin.from('courses').select('closed_at').eq('id', hc!.id).single()).data!.closed_at).toBeNull();
  const { data: back } = await admin.from('course_library').select('status').eq('name', 'Hidden Creek Golf Course').single();
  expect(['linked', 'added']).toContain(back!.status);
  // Leave nothing behind for tests that count courses.
  await admin.from('course_library').delete().neq('state', '');
  await admin.from('courses').delete().in('id', [old!.id, hc!.id]);
  await admin.from('courses').update({ gcapi_id: null, city: null, state: null, address: null }).in('name', ['Goose Pond – Lake Course', 'Cherokee Ridge Country Club']);
});

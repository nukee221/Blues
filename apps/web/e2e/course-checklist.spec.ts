import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

// Admin › Courses sorted three ways, each row saying what is missing (Stephen, 2026-12-14).
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

async function addCourse(name: string, holes: number, points: number) {
  const { data: c } = await admin.from('courses').insert({ name, city: 'Testville', lat: 34.7, lon: -86.6 }).select('id').single();
  const { data: t } = await admin.from('tees').insert({ course_id: c!.id, name: 'Blue', rating: 70.2, slope: 126, par: 72 }).select('id').single();
  await admin.from('holes').insert(Array.from({ length: holes }, (_, i) => ({ tee_id: t!.id, number: i + 1, par: 4, stroke_index: i + 1 })));
  if (points) await admin.from('course_points').insert(Array.from({ length: points }, (_, i) => [
    { course_id: c!.id, hole: i + 1, kind: 'tee', lat: 34.7 + i / 1000, lon: -86.6 },
    { course_id: c!.id, hole: i + 1, kind: 'green', lat: 34.7 + i / 1000, lon: -86.599 },
  ]).flat());
  return c!.id as string;
}

test('courses sorted: Needs information, Needs holes marked, Complete, each saying what is missing', async ({ browser }) => {
  const k = Date.now();
  const ids = [
    await addCourse(`Zcheck Info ${k}`, 9 + 0, 0).then(async (id) => {
      // An 18-hole course whose Blue tee has only the front nine.
      const { data: t } = await admin.from('tees').insert({ course_id: id, name: 'White', rating: 68.9, slope: 118, par: 72 }).select('id').single();
      await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: t!.id, number: i + 1, par: 4, stroke_index: i + 1 })));
      return id;
    }),
    await addCourse(`Zcheck Map ${k}`, 18, 7),
    await addCourse(`Zcheck Done ${k}`, 18, 18),
  ];
  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto('/admin/courses');
  const groups = p.getByRole('navigation', { name: 'Course groups' });
  await expect(groups.getByRole('link', { name: /Needs information/ })).toHaveAttribute('aria-current', 'page');
  const row = (name: string) => p.getByTestId('course-row').filter({ hasText: name });
  await expect(row(`Zcheck Info ${k}`)).toContainText('Blue: holes 10–18 missing');
  await expect(row(`Zcheck Info ${k}`)).toContainText('Holes marked: 0 of 18');
  await expect(row(`Zcheck Map ${k}`)).toHaveCount(0);
  if (shots) await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
  if (shots) await p.screenshot({ path: `${shots}/courses-needs-info.png`, fullPage: true });

  await groups.getByRole('link', { name: /Needs holes marked/ }).click();
  await expect(groups.getByRole('link', { name: /Needs holes marked/ })).toHaveAttribute('aria-current', 'page');
  await expect(row(`Zcheck Map ${k}`)).toContainText('Holes marked: 7 of 18');
  await expect(row(`Zcheck Map ${k}`).getByRole('link')).toHaveAttribute('href', `/admin/courses/${ids[1]}/map`);
  await expect(row(`Zcheck Info ${k}`)).toHaveCount(0);
  if (shots) await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
  if (shots) await p.screenshot({ path: `${shots}/courses-needs-holes.png`, fullPage: true });

  await groups.getByRole('link', { name: /Complete/ }).click();
  await expect(row(`Zcheck Done ${k}`)).toBeVisible();
  await expect(row(`Zcheck Done ${k}`).locator('li')).toHaveCount(0);

  await admin.from('courses').delete().in('id', ids);
});

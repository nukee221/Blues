import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const PARS = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 5, 3, 4, 4];

// Normal runs turn remembering off (the other tests change courses straight in the database). Run this one on its own:
//   E2E_RESET=1 E2E_REMEMBER=1 pnpm e2e remember
test.skip(process.env.E2E_REMEMBER !== '1', 'Only with E2E_REMEMBER=1');

async function addCourse(name: string) {
  const { data: c } = await admin.from('courses').insert({ name, lat: 34.7, lon: -86.6, location_checked_at: new Date().toISOString() }).select('id').single();
  const { data: t } = await admin.from('tees').insert({ course_id: c!.id, name: 'Blue', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: t!.id, number: i + 1, par, stroke_index: i + 1 })));
  return c!.id as string;
}

// Course lists and club names are remembered for 5 minutes (Stephen, Dec 2026); a save in the app shows at once.
test('courses and the tour name are remembered; a save in the app clears them', async ({ browser }) => {
  const { data: tour } = await admin.from('clubs').select('id, name').eq('is_tour', true).single();
  const ids: string[] = [];
  try {
    const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await boss.goto('/rounds/new');
    const list = boss.getByRole('list', { name: 'Courses' });
    await expect(list.getByRole('button').first()).toBeVisible();
    const banner = boss.getByRole('banner');
    await expect(banner).toContainText(tour!.name as string);

    // Changed straight in the database: the remembered copies still show.
    ids.push(await addCourse('Remembered Links'), await addCourse('Closing Pines'));
    await admin.from('clubs').update({ name: 'Database Tour' }).eq('id', tour!.id);
    await boss.reload();
    await expect(list.getByRole('button').first()).toBeVisible();
    await expect(list.getByRole('button', { name: 'Remembered Links', exact: true })).toHaveCount(0);
    await expect(banner).toContainText(tour!.name as string);

    // Saved in the app: the commissioner renames a course and the tour, and both show at once.
    await boss.goto(`/admin/courses/${ids[1]}`);
    await boss.getByLabel('Course name').fill('Renamed Pines');
    await boss.getByRole('button', { name: 'Save course' }).click();
    await expect(boss.getByText(/Saved Renamed Pines/).first()).toBeVisible();
    await boss.goto('/rounds/new');
    await expect(list.getByRole('button', { name: 'Remembered Links', exact: true })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Renamed Pines', exact: true })).toBeVisible();

    await boss.goto('/admin');
    await boss.getByLabel('Tour name').fill('Remember Tour');
    await boss.getByRole('button', { name: 'Save' }).click();
    await expect(boss.getByRole('banner')).toContainText('Remember Tour');
  } finally {
    await admin.from('clubs').update({ name: tour!.name }).eq('id', tour!.id);
    if (ids.length) await admin.from('courses').delete().in('id', ids);
  }
});

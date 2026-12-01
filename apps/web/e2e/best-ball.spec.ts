import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('best ball: choose it on the event form with 2 scores a hole and full team points; saved settings come back', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Best Ball Classic', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'net', registration_deadline: '2027-05-01T17:00:00Z' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });

  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await page.goto(`/admin/events/${ev!.id}`);
  await page.getByLabel('Scoring').selectOption('best_ball');
  await page.getByLabel('Scores that count on each hole').selectOption('2');
  await page.getByLabel('Season points for each player').selectOption('full');
  await expect(page.getByText('the team’s best net scores count')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.getByLabel('Scoring').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/best-ball-setting.png` });
  }
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect.poll(async () => (await admin.from('events').select('scoring, scores_per_hole, team_points').eq('id', ev!.id).single()).data).toEqual({ scoring: 'best_ball', scores_per_hole: 2, team_points: 'full' });
  await page.reload();
  await expect(page.getByLabel('Scores that count on each hole')).toHaveValue('2');
  await expect(page.getByLabel('Season points for each player')).toHaveValue('full');
});

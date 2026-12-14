import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const RULE = '4-club event: each player may carry only 4 clubs. Honor rule.';

test('4-club: set on the event form; the rule shows on the event page, tee sheet and scorecard with the tees', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, name, courses(name)').limit(1).single();
  const { data: me } = await admin.from('players').select('id').eq('email', 'player03@example.test').single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: '4 Club Scramble', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'net', registration_deadline: '2027-05-01T17:00:00Z' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByText('Edit event details').click(); // folded since 2026-12-14
  await boss.getByLabel('Club limit').selectOption('4');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await boss.getByLabel('Club limit').scrollIntoViewIfNeeded();
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/club-limit-setting.png` });
  }
  await boss.getByRole('button', { name: 'Save event' }).click();
  await expect.poll(async () => (await admin.from('events').select('club_limit').eq('id', ev!.id).single()).data?.club_limit).toBe(4);

  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  await admin.from('registrations').insert({ event_id: ev!.id, player_id: me!.id });
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: 'CHBFR4', tee_time: '09:00' }).select('id').single();
  await admin.from('group_players').insert({ group_id: g!.id, player_id: me!.id, playing_handicap: 9 });

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}`);
  await expect(page.getByRole('note')).toHaveText(RULE);
  await page.goto(`/events/${ev!.id}/tee-sheet`);
  await expect(page.getByRole('note')).toHaveText(RULE);
  await page.goto('/c/CHBFR4');
  await expect(page.getByRole('note')).toHaveText(RULE);
  const course = (tee!.courses as unknown as { name: string }).name;
  await expect(page.getByText(`${tee!.name} tees · ${course}`)).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/club-limit-scorecard.png` });
});

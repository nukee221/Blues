import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('print: tee sheet, one scorecard per group with stroke dots, and an A–Z check-in list', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(6);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Masters', event_type: 'major', format: 'stroke', status: 'in_progress', handicap_mode: 'net', club_limit: 4 }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-04-10', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: groups } = await admin.from('groups').insert([
    { round_id: round!.id, code: 'PRNTA2', tee_time: '08:00', start_hole: 1 },
    { round_id: round!.id, code: 'PRNTB3', tee_time: '08:10', start_hole: 1 },
  ]).select('id, code');
  const g = (c: string) => groups!.find((x) => x.code === c)!.id;
  await admin.from('group_players').insert(players!.map((p, i) => ({ group_id: g(i < 3 ? 'PRNTA2' : 'PRNTB3'), player_id: p.id, playing_handicap: [0, 9, 18, 4, 12, 22][i] })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}/rounds/${round!.id}`);
  await boss.getByRole('link', { name: 'Print tee sheet, scorecards, check-in list' }).click();
  await expect(boss.getByRole('cell', { name: 'Group 2' })).toBeVisible();
  await expect(boss.getByText('4-club event', { exact: false })).toBeVisible();

  await boss.getByRole('link', { name: 'Scorecards' }).click();
  await expect(boss.getByRole('region', { name: 'Group 1 scorecard' })).toBeVisible();
  await expect(boss.getByRole('region', { name: 'Group 2 scorecard' })).toContainText('PRNTB3');
  // Playing 22 gets two strokes on the hardest holes.
  await expect(boss.getByRole('region', { name: 'Group 2 scorecard' }).getByLabel('2 strokes').first()).toBeVisible();

  await boss.getByRole('link', { name: 'Check-in list' }).click();
  const names = [...players!.map((p) => p.name)].sort((a, b) => a.localeCompare(b));
  await expect(boss.locator('tbody tr').first()).toContainText(names[0]!);
  await expect(boss.locator('tbody tr')).toHaveCount(6);

  if (process.env.SHOT_DIR) {
    // Real print output: wider page, print styles.
    const wide = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    for (const [sheet, file, landscape] of [['cards', 'print-scorecards.pdf', true], ['checkin', 'print-check-in.pdf', false], ['tee', 'print-tee-sheet.pdf', false]] as const) {
      await wide.goto(`/admin/events/${ev!.id}/rounds/${round!.id}/print?sheet=${sheet}`);
      await wide.emulateMedia({ media: 'print' });
      await wide.pdf({ path: `${process.env.SHOT_DIR}/${file}`, format: 'Letter', landscape, printBackground: true });
    }
  }
});

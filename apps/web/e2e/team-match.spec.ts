import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('team match play: draw the bracket from the teams, enter a result; players see team names', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(8);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Team Match Play', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', team_match: 'best_ball' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const last = (n: string) => n.split(' ').pop();
  for (let t = 0; t < 4; t++) {
    const pair = [players![t]!, players![7 - t]!];
    const { data: team } = await admin.from('teams').insert({ event_id: ev!.id, name: pair.map((p) => last(p.name)).join('/'), sort_order: t }).select('id').single();
    await admin.from('team_members').insert(pair.map((p) => ({ team_id: team!.id, event_id: ev!.id, player_id: p.id })));
  }

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  boss.on('dialog', (d) => void d.accept());
  await boss.goto(`/admin/events/${ev!.id}/bracket`);
  await boss.getByRole('button', { name: 'Draw bracket from teams' }).click();
  await expect(boss.getByRole('status')).toHaveText('Bracket drawn');
  await boss.getByLabel('R1M1 result winner').selectOption({ index: 1 });
  await boss.getByLabel('R1M1 result score').fill('3&2');
  await boss.getByRole('button', { name: 'Save result' }).first().click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/bracket`);
  await expect(page.getByTestId('match-status').first()).toHaveText('3&2');
  await expect(page.getByText(`${players![2]!.name} & ${players![5]!.name}`)).toBeVisible();
  if (process.env.SHOT_DIR) {
    for (const [p, name] of [[boss, 'team-match-admin'], [page, 'team-match-bracket']] as const) {
      await p.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
    }
  }
});

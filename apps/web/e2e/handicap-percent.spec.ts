import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('handicap percent: organizer picks a percent and off the low man; strokes played are saved, full handicaps come back on edit', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-07', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
    { round_id: r!.id, guest_name: 'Dana', position: 3 },
  ]).select('id, player_id, guest_name');
  const id = (n: string | null) => rps!.find((x) => (n ? x.guest_name === n : !!x.player_id))!.id;

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play skins' }).click();
  const setup = p.getByRole('region', { name: 'Skins' });
  await expect(setup.getByLabel('Handicap %')).toHaveValue('100');
  await expect(setup.getByTestId(`sk-off-${id(null)}`)).toHaveCount(0);
  await setup.locator(`#sk-st-${id('Pat')}`).fill('12');
  await setup.locator(`#sk-st-${id('Dana')}`).fill('20');
  await setup.getByLabel('Handicap %').fill('80');
  // 80%: 3, 10, 16. Off the low man: 0, 7, 13.
  await expect(setup.getByTestId(`sk-off-${id('Dana')}`)).toHaveText('plays off 16');
  await setup.getByRole('group', { name: 'Off the low man' }).getByRole('button', { name: 'Yes' }).click();
  await expect(setup.getByTestId(`sk-off-${id(null)}`)).toHaveText('plays off 0');
  await expect(setup.getByTestId(`sk-off-${id('Pat')}`)).toHaveText('plays off 7');
  await expect(setup.getByTestId(`sk-off-${id('Dana')}`)).toHaveText('plays off 13');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/handicap-percent-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start skins' }).click();

  const board = p.getByTestId('skins');
  await expect(board).toContainText('Net at 80%, off the low man · ties carry over · points only');
  if (shots) await board.screenshot({ path: `${shots}/handicap-percent-board.png` });
  const { data: g } = await admin.from('casual_round_games').select('settings').eq('round_id', r!.id).eq('kind', 'skins').single();
  expect(g!.settings).toMatchObject({
    percent: 80, offLow: true,
    strokes: { [id(null)]: 0, [id('Pat')]: 7, [id('Dana')]: 13 },
    fullStrokes: { [id(null)]: 4, [id('Pat')]: 12, [id('Dana')]: 20 },
  });

  // Change: the full handicaps and the percent come back.
  await board.getByRole('button', { name: 'Change' }).click();
  await expect(setup.getByLabel('Handicap %')).toHaveValue('80');
  await expect(setup.locator(`#sk-st-${id('Dana')}`)).toHaveValue('20');
  await setup.getByLabel('Handicap %').fill('100');
  await setup.getByRole('group', { name: 'Off the low man' }).getByRole('button', { name: 'No' }).click();
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Net · ties carry over');
  const { data: g2 } = await admin.from('casual_round_games').select('settings').eq('round_id', r!.id).eq('kind', 'skins').single();
  expect(g2!.settings).toMatchObject({ percent: 100, offLow: false, strokes: { [id('Dana')]: 20 } });
  expect(g2!.settings).not.toHaveProperty('fullStrokes');
});

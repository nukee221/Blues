import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('hole timer: start the clock, time on the hole against the target, red when slow; Nudge shows on the other phone', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const [steve, terry] = [await freshPlayer('ck1', 'Steve Clock'), await freshPlayer('ck2', 'Terry Clock')];
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: steve.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
  await admin.from('casual_round_players').insert([{ round_id: r!.id, player_id: steve.id, position: 0 }, { round_id: r!.id, player_id: terry.id, position: 1 }]);

  const s = await (await phoneAs(browser, baseURL, steve.email)).newPage();
  await s.goto(`/rounds/${r!.id}`);
  const timer = s.getByRole('region', { name: 'Hole timer' });
  await timer.getByLabel('Target').selectOption({ label: '4:00 for 18' });
  await timer.getByRole('button', { name: 'Tee off: start the clock' }).click();
  await expect(s.getByTestId('hole-timer')).toHaveAttribute('data-status', 'on_pace');
  await expect(s.getByTestId('hole-timer')).toContainText('Hole 1:');
  await expect(s.getByTestId('hole-timer')).toContainText('target 13 min a hole');
  await expect(s.getByTestId('round-pace')).toContainText('on pace (4:00 for 18)');
  const { data: row } = await admin.from('casual_rounds').select('pace_minutes, clock_started_at').eq('id', r!.id).single();
  expect(row!.pace_minutes).toBe(240);
  expect(row!.clock_started_at).not.toBeNull();

  // 40 minutes on the first hole: red, 27 minutes behind.
  await admin.from('casual_rounds').update({ clock_started_at: new Date(Date.now() - 40 * 60000).toISOString() }).eq('id', r!.id);
  await s.reload();
  await expect(s.getByTestId('hole-timer')).toHaveAttribute('data-status', 'slow');
  await expect(s.getByTestId('round-pace')).toContainText(/Round 0:4\d · 2\d min behind/);
  await expect(s.getByTestId('hole-time')).toHaveText(/^4\d:\d\d$/);
  if (shots) {
    await s.addStyleTag({ content: flow });
    await s.screenshot({ path: `${shots}/hole-timer.png` });
  }

  await s.getByRole('button', { name: 'Nudge the group ⏱' }).click();
  await expect(s.getByRole('status')).toHaveText('Nudge saved. Phones with the round open show it within about 30 seconds.');
  await expect(s.getByTestId('nudge')).toHaveCount(0); // not on the phone that sent it
  await s.getByRole('button', { name: 'Nudge the group ⏱' }).click();
  await expect(s.getByRole('status')).toHaveText('The group was nudged a moment ago');

  // No signal: it says so, and never that it was sent (HQ #34).
  await admin.from('casual_rounds').update({ nudged_at: new Date(Date.now() - 10 * 60000).toISOString() }).eq('id', r!.id);
  await s.context().setOffline(true);
  await s.getByRole('button', { name: 'Nudge the group ⏱' }).click();
  await expect(s.getByRole('status')).toHaveText('Nudge not sent: check your connection');
  await s.context().setOffline(false);
  await s.getByRole('button', { name: 'Nudge the group ⏱' }).click();
  await expect(s.getByRole('status')).toHaveText(/^Nudge saved/);

  const t = await (await phoneAs(browser, baseURL, terry.email)).newPage();
  await t.goto(`/rounds/${r!.id}`);
  await expect(t.getByTestId('nudge')).toHaveText(/Steve Clock nudged the group: pick up the pace/);
  if (shots) {
    await t.addStyleTag({ content: flow });
    await t.screenshot({ path: `${shots}/nudge.png` });
  }
  await t.getByTestId('nudge').getByRole('button', { name: 'OK' }).click();
  await expect(t.getByTestId('nudge')).toHaveCount(0);
  await t.reload();
  await expect(t.getByTestId('hole-timer')).toBeVisible();
  await expect(t.getByTestId('nudge')).toHaveCount(0); // seen on this phone

  await admin.from('casual_rounds').delete().eq('id', r!.id);
  await removePlayer(steve);
  await removePlayer(terry);
});

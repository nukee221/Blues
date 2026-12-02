import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('closest to the pin: commissioner picks the hole, scorers enter distances, the closest wins', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').range(4, 9);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Pin Seeker Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: ga } = await admin.from('groups').insert({ round_id: rd!.id, code: 'PNA234', tee_time: '08:00' }).select('id').single();
  const { data: gb } = await admin.from('groups').insert({ round_id: rd!.id, code: 'PNB234', tee_time: '08:10' }).select('id').single();
  await admin.from('group_players').insert(players!.slice(0, 3).map((p) => ({ group_id: ga!.id, player_id: p.id, playing_handicap: 0 })));
  await admin.from('group_players').insert(players!.slice(3, 6).map((p) => ({ group_id: gb!.id, player_id: p.id, playing_handicap: 0 })));

  // The commissioner ticks hole 1.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}/rounds/${rd!.id}`);
  const box = c.getByRole('region', { name: 'Closest to the pin' });
  await box.getByRole('button', { name: 'Hole 1, par', exact: false }).click();
  await box.getByRole('button', { name: 'Save holes' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');

  // Group A's scorer: Hole 1 shows the box; enter 8 ft 4 in for the second player.
  const a = await (await anonymousPhone(browser, baseURL)).newPage();
  await a.goto('/c/PNA234');
  await a.getByRole('combobox', { name: 'Scorer' }).selectOption({ index: 1 });
  await a.getByRole('button', { name: 'Keep score on this phone' }).click();
  const pin = a.getByRole('region', { name: 'Closest to the pin' });
  await expect(pin).toContainText('Nobody on the green yet this round');
  await pin.getByLabel('Closest player').selectOption({ label: players![1]!.name });
  await pin.getByLabel('Feet').fill('8');
  await pin.getByLabel('Inches').fill('4');
  await pin.getByRole('button', { name: 'Save' }).click();
  await expect(pin).toContainText(`Closest so far: ${players![1]!.name}, 8 ft 4 in`);
  if (shots) {
    await pin.scrollIntoViewIfNeeded();
    await a.screenshot({ path: `${shots}/ctp-card.png` });
  }

  // Group B's scorer: closer, 5 ft.
  const b = await (await anonymousPhone(browser, baseURL)).newPage();
  await b.goto('/c/PNB234');
  await b.getByRole('combobox', { name: 'Scorer' }).selectOption({ index: 1 });
  await b.getByRole('button', { name: 'Keep score on this phone' }).click();
  const pinB = b.getByRole('region', { name: 'Closest to the pin' });
  await expect(pinB).toContainText(`Closest so far: ${players![1]!.name}, 8 ft 4 in`);
  await pinB.getByLabel('Closest player').selectOption({ label: players![4]!.name });
  await pinB.getByLabel('Feet').fill('5');
  await pinB.getByRole('button', { name: 'Save' }).click();
  await expect(pinB).toContainText(`Closest so far: ${players![4]!.name}, 5 ft`);

  // Everyone sees the winner on the event page; the commissioner sees it on the round page.
  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  const list = p.getByRole('region', { name: '📍 Closest to the pin' });
  await expect(list).toContainText(`Hole 1${players![4]!.name} · 5 ft`);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await list.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/ctp-event.png` });
  }
  await c.reload();
  await expect(box).toContainText(`${players![4]!.name} · 5 ft`);
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/ctp-admin.png` });
  }
});

import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('changes & weather: move tee times up, postpone a round, post a notice; players see it on the event page', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').range(4, 7);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Fall Classic', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net' }).select('id').single();
  const { data: rs } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: ev!.id, round_number: n, tee_id: tee!.id, play_date: `2027-11-2${n}`, kind: 'stroke' }))).select('id, round_number');
  const r2 = rs!.find((r) => r.round_number === 2)!.id;
  const r1 = rs!.find((r) => r.round_number === 1)!.id;
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: a } = await admin.from('groups').insert({ round_id: r1, code: 'FCL234', tee_time: '09:30' }).select('id').single();
  const { data: b } = await admin.from('groups').insert({ round_id: r1, code: 'FCL345', tee_time: '09:40' }).select('id').single();
  await admin.from('group_players').insert([...players!.slice(0, 2).map((p) => ({ group_id: a!.id, player_id: p.id })), ...players!.slice(2).map((p) => ({ group_id: b!.id, player_id: p.id }))]);

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Changes & weather' });
  // Round 1: everyone two hours earlier (9:30 / 9:40 -> 7:30 / 7:40).
  await box.getByRole('button', { name: 'Tee times' }).first().click();
  const panel = box.getByRole('group', { name: 'Round 1 change' });
  await panel.getByRole('button', { name: '−2 h' }).click();
  await expect(panel.getByLabel(`Tee time for ${players![0]!.name}, ${players![1]!.name}`)).toHaveValue('07:30');
  await panel.getByLabel('Reason').fill('heat');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await panel.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/changes-tee-times.png` });
  }
  await panel.getByRole('button', { name: 'Save tee times' }).click();
  await expect(box.getByRole('status')).toHaveText('Tee times saved');
  const { data: gs } = await admin.from('groups').select('tee_time').eq('round_id', r1).order('tee_time');
  expect(gs!.map((g) => String(g.tee_time).slice(0, 5))).toEqual(['07:30', '07:40']);

  // Round 2: postponed, date to be announced.
  await box.getByRole('button', { name: 'Move / postpone' }).nth(1).click();
  const p2 = box.getByRole('group', { name: 'Round 2 change' });
  await p2.getByLabel('Reason').fill('course closed after the storm');
  await p2.getByRole('button', { name: 'Postpone: date to be announced' }).click();
  await expect(box.getByRole('status')).toHaveText('Round 2 postponed');
  // A notice.
  await box.getByRole('button', { name: 'Post a notice' }).click();
  await box.getByLabel('Notice text').fill('Round 1 tees off two hours early: 7:30 and 7:40. Cart path only.');
  await box.getByRole('button', { name: 'Post notice' }).click();
  await expect(box.getByRole('status')).toHaveText('Notice posted');
  const { data: rd } = await admin.from('rounds').select('play_date, change_note').eq('id', r2).single();
  expect(rd).toEqual({ play_date: null, change_note: 'Postponed: new date to be announced (course closed after the storm)' });

  // A player sees it.
  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  await expect(p.getByRole('region', { name: 'Notice' })).toContainText('two hours early');
  await expect(p.getByRole('list', { name: 'Changes' })).toContainText('Round 2: Postponed: new date to be announced (course closed after the storm)');
  await expect(p.getByText('Date to be announced').first()).toBeVisible();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/changes-event.png`, fullPage: true });
  }
  await p.goto('/events');
  await expect(p.getByRole('link', { name: /Fall Classic/ })).toContainText('Postponed');
  // The chat says it too.
  const { data: chat } = await admin.from('chat_messages').select('body').eq('event_id', ev!.id);
  expect(chat!.map((x) => x.body as string).join(' ')).toMatch(/tee times changed.*7:30/);
});

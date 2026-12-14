import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('nassau: head-to-head with automatic presses, then as a field pool', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).order('number');
  const par = new Map(((holes ?? []) as { number: number; par: number }[]).map((h) => [h.number, h.par]));
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 4);
  const ps = players!;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Nassau Classic', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: deadline }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Commissioner: gross, head-to-head, $5 a bet; players 0 and 2 ticked.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Nassau' });
  await box.getByRole('button', { name: 'Gross' }).click();
  await box.getByLabel('Amount of each bet in dollars').fill('5');
  for (const i of [0, 2]) await box.getByRole('checkbox', { name: ps[i]!.name }).check();
  await box.getByRole('button', { name: 'Save Nassau' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/nassau-admin.png` });
  }

  // player03 (index 1) joins from the event page.
  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  await expect(p.getByText('head-to-head in your group, gross, $5 a bet · 2 in')).toBeVisible();
  await p.getByRole('button', { name: 'Join the Nassau' }).click();
  await expect(p.getByRole('button', { name: 'You’re in · Leave the Nassau' })).toBeVisible();
  // The button flips at once; wait for the save itself before sign-up closes below (2026-12-14: the round used to
  // start before the save arrived, so it was refused and the Nassau had 2 players, not 3).
  await expect.poll(async () => (await admin.from('registrations').select('in_nassau').eq('event_id', ev!.id).eq('player_id', ps[1]!.id).single()).data?.in_nassau).toBe(true);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/nassau-join.png` });
  }

  // Round played: players 0–2 together, player 3 (not in) in another group. Scores relative to par.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  const { data: g1 } = await admin.from('groups').insert({ round_id: rd!.id, code: 'NAA234', tee_time: '08:00' }).select('id').single();
  const { data: g2 } = await admin.from('groups').insert({ round_id: rd!.id, code: 'NAB234', tee_time: '08:10' }).select('id').single();
  await admin.from('group_players').insert(ps.slice(0, 3).map((x) => ({ group_id: g1!.id, player_id: x.id, playing_handicap: 0 })));
  await admin.from('group_players').insert({ group_id: g2!.id, player_id: ps[3]!.id, playing_handicap: 0 });
  // Player 0: bogeys 1 and 2 (2 down: presses start on 3), birdie 5. Player 2: birdie 12.
  const over = [{ 1: 1, 2: 1, 5: -1 }, {}, { 12: -1 }, {}] as Record<number, number>[];
  const rows = ps.flatMap((x, i) => Array.from({ length: 18 }, (_, h) => ({ group_id: i < 3 ? g1!.id : g2!.id, player_id: x.id, hole: h + 1, gross: par.get(h + 1)! + (over[i]![h + 1] ?? 0) })));
  const { error } = await admin.from('scores').insert(rows);
  expect(error).toBeNull();
  await admin.from('groups').update({ locked: true }).in('id', [g1!.id, g2!.id]);

  await p.reload();
  const board = p.getByRole('region', { name: '🤝 Nassau' });
  await expect(board).toContainText('Settled · presses start at 2 down');
  await expect(board).toContainText(`${ps[2]!.name}+$20`);
  await expect(board).toContainText(`${ps[0]!.name}−$10`);
  await expect(board).toContainText(`${ps[1]!.name}−$10`);
  await expect(board).not.toContainText(ps[3]!.name);
  const m = board.locator('details', { hasText: `${ps[0]!.name} vs ${ps[1]!.name}` });
  await m.locator('summary').click();
  await expect(m).toContainText(`Front 9${ps[1]!.name} won 1 up`);
  await expect(m).toContainText(`Front press (from 3)${ps[0]!.name} won 1 up`);
  await expect(m).toContainText('Back 9Halved');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await board.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/nassau-board.png`, fullPage: true });
  }

  // Commissioner switches to a field pool, $10 buy-in: pot $30, $10 each for front, back and overall.
  await c.reload();
  await box.getByRole('button', { name: 'Field pool' }).click();
  await box.getByLabel('Buy-in in dollars, per player, per round').fill('10');
  await box.getByRole('button', { name: 'Save Nassau' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  await p.reload();
  await expect(board).toContainText('Pot $30 · $10 each for front, back and overall');
  await expect(board).toContainText(`Front 9${ps[1]!.name}, ${ps[2]!.name}`);
  await expect(board).toContainText('$5 each');
  await expect(board).toContainText(`Back 9${ps[2]!.name}`);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await board.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/nassau-pool.png`, fullPage: true });
  }
});

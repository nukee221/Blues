import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('skins: commissioner sets up the game, a player joins, the event page shows skins and payouts', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  // player02..player06; player03 (index 1) joins the skins themselves; player06 stays out.
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 5);
  const ps = players!;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Skins Classic', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: deadline }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Commissioner: gross skins, ties carry over, $10, three players ticked.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Skins' });
  await box.getByRole('button', { name: 'Gross' }).click();
  await box.getByLabel('Buy-in in dollars, per player, per round').fill('10');
  for (const i of [0, 2, 3]) await box.getByRole('checkbox', { name: ps[i]!.name }).check();
  await expect(box).toContainText('In the skins: 3 of 5');
  await box.getByRole('button', { name: 'Save skins' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/skins-admin.png` });
  }

  // player03 joins from the event page.
  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  await expect(p.getByText('gross, $10 a round · 3 in')).toBeVisible();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/skins-join.png` });
  }
  await p.getByRole('button', { name: 'Join the skins' }).click();
  await expect(p.getByRole('button', { name: 'You’re in · Leave the skins' })).toBeVisible();
  await expect(p.getByText('gross, $10 a round · 4 in')).toBeVisible();
  const { data: reg } = await admin.from('registrations').select('in_skins').eq('event_id', ev!.id).eq('player_id', ps[1]!.id).single();
  expect(reg!.in_skins).toBe(true);

  // The round is under way: front nine scored.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  const { data: g1 } = await admin.from('groups').insert({ round_id: rd!.id, code: 'SKA234', tee_time: '08:00' }).select('id').single();
  const { data: g2 } = await admin.from('groups').insert({ round_id: rd!.id, code: 'SKB234', tee_time: '08:10' }).select('id').single();
  await admin.from('group_players').insert(ps.slice(0, 3).map((x) => ({ group_id: g1!.id, player_id: x.id, playing_handicap: 0 })));
  await admin.from('group_players').insert(ps.slice(3, 5).map((x) => ({ group_id: g2!.id, player_id: x.id, playing_handicap: 0 })));
  // Hole by hole, players 0–3 (player 4 is not in the skins and shoots 2s everywhere: it must not count).
  const front: number[][] = [
    [3, 4, 4, 4], // 1: player 0
    [4, 4, 4, 4], // 2: tie, carries
    [4, 3, 4, 4], // 3: player 1 wins 2
    [4, 4, 3, 4], // 4: player 2
    [5, 5, 4, 4], // 5: tie
    [4, 4, 4, 4], // 6: tie
    [2, 4, 4, 4], // 7: player 0 wins 3
    [5, 5, 5, 4], // 8: player 3
    [4, 4, 4, 4], // 9: tie, carries
  ];
  const rows = front.flatMap((scores, h) => [
    ...scores.map((gross, i) => ({ group_id: i < 3 ? g1!.id : g2!.id, player_id: ps[i]!.id, hole: h + 1, gross })),
    { group_id: g2!.id, player_id: ps[4]!.id, hole: h + 1, gross: 2 },
  ]);
  await admin.from('scores').insert(rows);

  await p.reload();
  const board = p.getByRole('region', { name: '💰 Skins' });
  await expect(board).toContainText('8 skins won · pot $40 · $5 a skin · so far');
  await expect(board).toContainText(`${ps[0]!.name}4 skins$20`);
  await expect(board).not.toContainText(ps[4]!.name);
  await board.getByText('Hole by hole').click();
  await expect(board).toContainText(`Hole 7${ps[0]!.name} · 2 · 3 skins`);
  await expect(board).toContainText('Hole 9Tied at 4 · carries over');
  await expect(board).toContainText('Hole 10Waiting on scores');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await board.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/skins-board.png`, fullPage: true });
  }

  // Sign-up closed: no Join button any more; the commissioner can still change who is in.
  await expect(p.getByRole('button', { name: /Leave the skins/ })).toHaveCount(0);
});

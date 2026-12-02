import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('rain and injuries: suspend play, end the round after 9, withdraw an injured player, a make-up group', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').range(4, 7);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Storm Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: rs } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: ev!.id, round_number: n, tee_id: tee!.id, play_date: `2027-10-0${n + 1}`, kind: 'stroke' }))).select('id, round_number');
  const r1 = rs!.find((r) => r.round_number === 1)!.id;
  const r2 = rs!.find((r) => r.round_number === 2)!.id;
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const groups: Record<string, string[]> = {};
  for (const [rid, code] of [[r1, 'STM'], [r2, 'STN']] as const) {
    groups[rid] = [];
    for (const [k, pair] of [players!.slice(0, 2), players!.slice(2)].entries()) {
      const { data: g } = await admin.from('groups').insert({ round_id: rid, code: `${code}${k}23`, tee_time: k ? '09:40' : '09:30' }).select('id').single();
      await admin.from('group_players').insert(pair.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
      groups[rid]!.push(g!.id);
    }
  }
  // The storm hits after the front nine (one group got through 11).
  await admin.from('scores').insert(groups[r1]!.flatMap((gid, k) => players!.slice(k * 2, k * 2 + 2).flatMap((p, i) => pars.filter((x) => x.number <= (k ? 9 : 11)).map((x) => ({ group_id: gid, player_id: p.id, hole: x.number, gross: x.par + (x.number === 1 ? k * 2 + i : 0) })))));

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Changes & weather' });
  await box.getByRole('button', { name: 'Rain / storm' }).first().click();
  let panel = box.getByRole('group', { name: 'Round 1 change' });
  await panel.getByLabel('Reason').fill('lightning');
  await panel.getByRole('button', { name: 'Suspend play' }).click();
  await expect(box.getByRole('status')).toHaveText('Play suspended');
  expect((await admin.from('rounds').select('suspended_at').eq('id', r1).single()).data!.suspended_at).not.toBeNull();

  // The course closes for the day: the front nine counts.
  await box.getByRole('button', { name: 'Rain / storm' }).first().click();
  panel = box.getByRole('group', { name: 'Round 1 change' });
  await expect(panel.getByText('Play is suspended')).toBeVisible();
  await panel.getByLabel('The holes every player finished (9)').check();
  await panel.getByLabel('Reason').fill('course closed');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await panel.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/weather-rain.png` });
  }
  await panel.getByRole('button', { name: 'Count these holes' }).click();
  await expect(box.getByRole('status')).toHaveText('Round 1 shortened');
  const { data: rd } = await admin.from('rounds').select('holes_counted, suspended_at').eq('id', r1).single();
  expect(rd).toEqual({ holes_counted: [1, 2, 3, 4, 5, 6, 7, 8, 9], suspended_at: null });

  // An injury: out for round 2, keeps last-place points.
  const hurt = players![3]!;
  await box.getByRole('button', { name: 'Withdraw a player' }).click();
  const wd = box.getByRole('group', { name: 'Withdraw a player' });
  await wd.getByLabel('Player to withdraw').selectOption(hurt.id);
  await wd.getByLabel('Last-place points (behind everyone who finishes)').check();
  await wd.getByLabel('Reason').fill('knee');
  if (shots) {
    await wd.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/weather-withdraw.png` });
  }
  await wd.getByRole('button', { name: 'Withdraw' }).click();
  await expect(box.getByRole('status')).toHaveText('Player withdrawn');
  await expect(box.getByRole('list', { name: 'Withdrawn' })).toContainText(`${hurt.name}: withdrawn, last-place points`);

  // Round 2: one player plays it on another day.
  const away = players![0]!;
  await box.getByRole('listitem').filter({ hasText: 'Round 2:' }).getByRole('button', { name: 'Make-up group' }).click();
  const mk = box.getByRole('group', { name: 'Round 2 change' });
  await mk.getByLabel(away.name).check();
  await mk.getByLabel('Make-up date').fill('2027-10-05');
  await mk.getByLabel('Make-up tee time').fill('08:00');
  await mk.getByRole('button', { name: 'Add make-up group' }).click();
  await expect(box.getByRole('status')).toHaveText('Make-up group added');
  const { data: mg } = await admin.from('groups').select('id, play_date, group_players(player_id)').eq('round_id', r2).not('play_date', 'is', null);
  expect(mg!.map((g) => [g.play_date, (g.group_players as { player_id: string }[]).map((m) => m.player_id)])).toEqual([['2027-10-05', [away.id]]]);

  // A player sees the shortened round and the make-up group.
  const p = await (await phoneAs(browser, baseURL, 'player06@example.test')).newPage();
  await p.goto(`/events/${ev!.id}/leaderboard?round=1`);
  await expect(p.getByText('Shortened round: holes 1–9 count.')).toBeVisible();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/weather-leaderboard.png` });
  }
  await p.goto(`/events/${ev!.id}/tee-sheet`);
  await expect(p.getByText(/Make-up .*8:00/)).toBeVisible();
});

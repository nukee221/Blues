import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('best ball: choose it on the event form with 2 scores a hole and full team points; saved settings come back', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Best Ball Classic', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'net', registration_deadline: '2027-05-01T17:00:00Z' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });

  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await page.goto(`/admin/events/${ev!.id}`);
  await page.getByText('Edit event details').click(); // folded since 2026-12-14
  await page.getByLabel('Individual or teams').selectOption('teams');
  await expect(page.getByLabel('Players per team')).toHaveValue('2');
  await page.getByLabel('Let players pick their partner when they sign up').check();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.getByLabel('Individual or teams').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/teams-on-form.png` });
  }
  await page.getByLabel('Scoring').selectOption('best_ball');
  await page.getByLabel('Scores that count on each hole').selectOption('2');
  await page.getByLabel('Season points for each player').selectOption('full');
  await expect(page.getByText('the team’s best net scores count')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.getByLabel('Scoring').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/best-ball-setting.png` });
  }
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect.poll(async () => (await admin.from('events').select('scoring, scores_per_hole, team_points').eq('id', ev!.id).single()).data).toEqual({ scoring: 'best_ball', scores_per_hole: 2, team_points: 'full' });
  expect((await admin.from('events').select('team_size, partner_choice').eq('id', ev!.id).single()).data).toEqual({ team_size: 2, partner_choice: true });
  await page.reload();
  await expect(page.getByLabel('Scores that count on each hole')).toHaveValue('2');
  await expect(page.getByLabel('Season points for each player')).toHaveValue('full');
});

test('best ball: round and Total boards list teams with both handicaps, ranked by the best score per hole', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Best Ball Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', scoring: 'best_ball', scores_per_hole: 1 }).select('id').single();
  const { data: rounds } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: ev!.id, round_number: n, tee_id: tee!.id, play_date: `2027-05-1${n}`, kind: 'stroke' }))).select('id, round_number');
  const r1 = rounds!.find((r) => r.round_number === 1)!.id;
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const last = (n: string) => n.split(' ').pop();
  const [a, b, c, d] = players!;
  const { data: teams } = await admin.from('teams').insert([
    { event_id: ev!.id, name: `${last(a!.name)}/${last(b!.name)}`, sort_order: 0 },
    { event_id: ev!.id, name: `${last(c!.name)}/${last(d!.name)}`, sort_order: 1 },
  ]).select('id, sort_order');
  const t = (k: number) => teams!.find((x) => x.sort_order === k)!.id;
  await admin.from('team_members').insert([[a, 0], [b, 0], [c, 1], [d, 1]].map(([p, k]) => ({ team_id: t(k as number), event_id: ev!.id, player_id: (p as { id: string }).id })));
  // Two groups: the teams are split across them.
  const { data: groups } = await admin.from('groups').insert([{ round_id: r1, code: 'BBA1' }, { round_id: r1, code: 'BBA2' }]).select('id, code');
  const g = (code: string) => groups!.find((x) => x.code === code)!.id;
  await admin.from('group_players').insert([
    { group_id: g('BBA1'), player_id: a!.id, playing_handicap: 9 }, { group_id: g('BBA1'), player_id: c!.id, playing_handicap: 0 },
    { group_id: g('BBA2'), player_id: b!.id, playing_handicap: 14 }, { group_id: g('BBA2'), player_id: d!.id, playing_handicap: 0 },
  ]);
  // 9 holes each. Team 1 takes the better of a and b on every hole (each pars half the holes gross, with
  // strokes on top); team 2 (scratch) pars everything, so team 1 leads.
  const rows = pars.slice(0, 9).flatMap((par, i) => [
    { group_id: g('BBA1'), player_id: a!.id, hole: i + 1, gross: i % 2 === 0 ? par : par + 2 },
    { group_id: g('BBA2'), player_id: b!.id, hole: i + 1, gross: i % 2 === 1 ? par : par + 2 },
    { group_id: g('BBA1'), player_id: c!.id, hole: i + 1, gross: par },
    { group_id: g('BBA2'), player_id: d!.id, hole: i + 1, gross: par },
  ]);
  await admin.from('scores').insert(rows);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard?round=1`);
  const body = page.locator('tbody tr');
  await expect(body).toHaveCount(2);
  await expect(body.nth(0)).toContainText(`${last(a!.name)}/${last(b!.name)}`);
  await expect(body.nth(0)).toContainText('Hcp 9,14');
  await expect(body.nth(1)).toContainText(`${last(c!.name)}/${last(d!.name)}`);
  await expect(page.getByText('Net best ball (teams)')).toBeVisible();
  const shoot = async (name: string) => {
    if (!process.env.SHOT_DIR) return;
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
  };
  await shoot('best-ball-round');
  await page.goto(`/events/${ev!.id}/leaderboard?round=total`);
  await expect(page.locator('tbody tr').nth(0)).toContainText('Hcp 9,14');
  await shoot('best-ball-total');
});

test('shamble: the round board ranks teams by most Stableford points', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Hackers Cup Shamble', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', scoring: 'shamble', scores_per_hole: 1, allowance_pct: 75 }).select('id').single();
  const { data: rounds } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: ev!.id, round_number: n, tee_id: tee!.id, play_date: `2027-05-1${n}`, kind: 'stroke' }))).select('id, round_number');
  const r1 = rounds!.find((r) => r.round_number === 1)!.id;
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const last = (n: string) => n.split(' ').pop();
  const [a, b, c, d] = players!;
  const { data: teams } = await admin.from('teams').insert([
    { event_id: ev!.id, name: `${last(a!.name)}/${last(b!.name)}`, sort_order: 0 },
    { event_id: ev!.id, name: `${last(c!.name)}/${last(d!.name)}`, sort_order: 1 },
  ]).select('id, sort_order');
  const t = (k: number) => teams!.find((x) => x.sort_order === k)!.id;
  await admin.from('team_members').insert([[a, 0], [b, 0], [c, 1], [d, 1]].map(([p, k]) => ({ team_id: t(k as number), event_id: ev!.id, player_id: (p as { id: string }).id })));
  // Two groups: the teams are split across them.
  const { data: groups } = await admin.from('groups').insert([{ round_id: r1, code: 'SHA1' }, { round_id: r1, code: 'SHA2' }]).select('id, code');
  const g = (code: string) => groups!.find((x) => x.code === code)!.id;
  await admin.from('group_players').insert([
    { group_id: g('SHA1'), player_id: a!.id, playing_handicap: 9 }, { group_id: g('SHA1'), player_id: c!.id, playing_handicap: 0 },
    { group_id: g('SHA2'), player_id: b!.id, playing_handicap: 14 }, { group_id: g('SHA2'), player_id: d!.id, playing_handicap: 0 },
  ]);
  // 9 holes each. Team 1 takes the better of a and b on every hole (each pars half the holes gross, with
  // strokes on top); team 2 (scratch) pars everything, so team 1 leads.
  const rows = pars.slice(0, 9).flatMap((par, i) => [
    { group_id: g('SHA1'), player_id: a!.id, hole: i + 1, gross: i % 2 === 0 ? par : par + 2 },
    { group_id: g('SHA2'), player_id: b!.id, hole: i + 1, gross: i % 2 === 1 ? par : par + 2 },
    { group_id: g('SHA1'), player_id: c!.id, hole: i + 1, gross: par },
    { group_id: g('SHA2'), player_id: d!.id, hole: i + 1, gross: par },
  ]);
  await admin.from('scores').insert(rows);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard?round=1`);
  const body = page.locator('tbody tr');
  await expect(body).toHaveCount(2);
  await expect(body.nth(0)).toContainText(`${last(a!.name)}/${last(b!.name)}`);
  await expect(body.nth(0)).toContainText('Hcp 9,14');
  await expect(body.nth(1)).toContainText(`${last(c!.name)}/${last(d!.name)}`);
  await expect(page.getByText('Net shamble (teams, most points)')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Pts' })).toBeVisible();
  // Tap the leading team: its points by hole open under the row.
  await page.getByRole('button', { name: /show points by hole$/ }).first().click();
  await expect(page.getByLabel(/: points by hole$/)).toContainText('OUT');
  const shoot = async (name: string) => {
    if (!process.env.SHOT_DIR) return;
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
  };
  await shoot('shamble-round');
});

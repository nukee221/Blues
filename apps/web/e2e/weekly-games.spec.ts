import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

test('club weekly money game: a member sets it up, members sign up, rounds from two groups share one pot, money list', async ({ browser }) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const weekAgo = new Date(new Date(`${today}T12:00:00Z`).getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const { data: tee } = await admin.from('tees').select('id, course_id, holes(number, par), courses(name)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const courseName = (tee!.courses as unknown as { name: string }).name;
  const [evan, p6, p7] = [await freshPlayer('wk1', 'Evan Weekly'), await freshPlayer('wk2', 'Sam Weekly'), await freshPlayer('wk3', 'Lee Weekly')];

  const { data: club } = await admin.from('clubs').insert({ name: `Weekly Club ${Date.now()}`, status: 'active' }).select('id').single();
  await admin.from('club_members').insert([evan, p6, p7].map((p) => ({ club_id: club!.id, player_id: p.id, status: 'active', role: 'member' })));

  const p = await (await phoneAs(browser, baseURL, evan.email)).newPage();
  await p.goto(`/clubs/${club!.id}`);
  const section = p.getByRole('region', { name: 'Weekly money games' });
  await section.getByRole('link', { name: 'New weekly game' }).click();
  const form = p.getByRole('form', { name: 'Weekly game' });
  await form.getByLabel('Name').fill('Saturday skins');
  await form.getByLabel('Every').selectOption(String(weekday));
  await form.getByLabel('Course').selectOption({ label: courseName });
  await form.getByLabel('Buy-in').fill('10');
  await form.getByRole('button', { name: 'Both' }).click();
  await form.getByLabel('Places %').fill('60/40');
  await expect(form.getByLabel('Handicap %')).toHaveValue('100');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/weekly-game-setup.png`, fullPage: true });
  }
  await form.getByRole('button', { name: 'Start the weekly game' }).click();

  await expect(p.getByRole('heading', { level: 1, name: 'Saturday skins' })).toBeVisible();
  await expect(p.getByText(`Every ${WEEKDAYS[weekday]} · ${courseName}`)).toBeVisible();
  await expect(p.getByTestId('weekly-rules')).toHaveText('$10 buy-in · 50% skins, 50% low top 2 (60/40) · net');
  const gameId = p.url().split('/weekly/')[1]!.split(/[?/]/)[0]!;

  // Sign up, drop out, sign up again.
  await p.getByRole('button', { name: 'Sign me up' }).click();
  await expect(p.getByText('You’re in.')).toBeVisible();
  await p.getByRole('button', { name: 'Drop out' }).click();
  await expect(p.getByRole('button', { name: 'Sign me up' })).toBeVisible();
  await p.getByRole('button', { name: 'Sign me up' }).click();
  await expect(p.getByTestId('weekly-pot')).toHaveText('1 in · $10 pot ($5 skins, $5 places)');

  // Two more members sign up; two groups play. p7 (0) birdies every hole; p6 (8) and Evan (4) bogey every hole.
  await admin.from('club_weekly_signups').insert([p6, p7].map((x) => ({ game_id: gameId, play_date: today, player_id: x.id })));
  const { data: r1 } = await admin.from('casual_rounds').insert({ created_by: evan.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
  const { data: r2 } = await admin.from('casual_rounds').insert({ created_by: p7.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r1!.id, player_id: evan.id, position: 1, course_handicap: 4 },
    { round_id: r1!.id, player_id: p6.id, position: 2, course_handicap: 8 },
    { round_id: r2!.id, player_id: p7.id, position: 1, course_handicap: 0 },
  ]).select('id, player_id');
  const rp = (id: string) => rps!.find((x) => x.player_id === id)!.id;
  await admin.from('casual_scores').insert([
    ...holes.map((h) => ({ round_player_id: rp(evan.id), hole: h.number, gross: h.par + 1 })),
    ...holes.map((h) => ({ round_player_id: rp(p6.id), hole: h.number, gross: h.par + 1 })),
    ...holes.map((h) => ({ round_player_id: rp(p7.id), hole: h.number, gross: h.par - 1 })),
  ]);
  // A week ago: Evan alone, no round.
  await admin.from('club_weekly_signups').insert({ game_id: gameId, play_date: weekAgo, player_id: evan.id });

  await p.reload();
  await expect(p.getByTestId('weekly-pot')).toHaveText('3 in · $30 pot ($15 skins, $15 places)');
  // Teed off: no dropping out now.
  await expect(p.getByText('You’re in.')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Drop out' })).toHaveCount(0);
  // p7 wins all 18 skins ($15) and 1st ($9); p6 is 2nd net ($6).
  const results = p.getByRole('table', { name: 'Results' });
  await expect(results.getByRole('row').nth(1)).toContainText(`1${p7.name}F-1818$24`);
  await expect(results.getByRole('row').nth(2)).toContainText(`2${p6.name}F+10$6`);
  await expect(results.getByRole('row').nth(3)).toContainText(`3${evan.name}F+14`);
  await expect(p.getByTestId('weekly-skins')).toContainText(`${p7.name} 1, 2, 3`);
  const list = p.getByRole('list', { name: 'Money list' });
  await expect(list.getByRole('listitem').first()).toContainText(p7.name);
  await expect(list.getByRole('listitem').first()).toContainText('+$14');
  await expect(list.getByRole('listitem').last()).toContainText(evan.name);
  await expect(list.getByRole('listitem').last()).toContainText('2 weeks · won $0');
  await expect(list.getByRole('listitem').last()).toContainText('−$20');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/weekly-game.png`, fullPage: true });
  }

  // Past weeks open; the organizer changes the game.
  await p.getByRole('link', { name: /1 in · \$10/ }).click();
  await expect(p.getByRole('heading', { name: /Week of/ })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Sign me up' })).toHaveCount(0);
  await p.getByRole('link', { name: 'This week' }).click();
  await p.getByRole('link', { name: 'Change the game' }).click();
  await form.getByLabel('Name').fill('Saturday money');
  await form.getByLabel('Handicap %').fill('80');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(p.getByRole('heading', { level: 1, name: 'Saturday money' })).toBeVisible();
  await expect(p.getByTestId('weekly-rules')).toContainText('net at 80%');

  // Another member can play but not change it; the club page lists it.
  const q = await (await phoneAs(browser, baseURL, p6.email)).newPage();
  await q.goto(`/clubs/${club!.id}/weekly/${gameId}`);
  await expect(q.getByText('You’re in.')).toBeVisible();
  await expect(q.getByRole('link', { name: 'Change the game' })).toHaveCount(0);
  await q.goto(`/clubs/${club!.id}`);
  await expect(q.getByRole('region', { name: 'Weekly money games' })).toContainText(`Every ${WEEKDAYS[weekday]} · ${courseName} · $10`);

  await admin.from('casual_rounds').delete().in('id', [r1!.id, r2!.id]);
  await admin.from('clubs').delete().eq('id', club!.id);
  for (const x of [evan, p6, p7]) await removePlayer(x);
});
